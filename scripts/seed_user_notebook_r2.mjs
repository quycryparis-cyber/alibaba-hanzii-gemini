#!/usr/bin/env node
/**
 * HanCidian v8.1 — Seed User Notebook into Cloudflare R2 Secret-Path Vault
 *
 * Reads a Hanzii CSV export (e.g. `c:\Users\DANGPC\Downloads\hanzii-bi (3).csv`),
 * parses all entries with the fixed 5-column Sino-Vi + Note parser,
 * encodes via `encodeCompactNotebookVault`, compresses with `zlib.gzipSync(level: 9)`,
 * and uploads directly to `PUT /api/notebook/vault` on Cloudflare Edge Worker.
 *
 * Usage:
 *   node scripts/seed_user_notebook_r2.mjs
 *   node scripts/seed_user_notebook_r2.mjs --verify
 *   node scripts/seed_user_notebook_r2.mjs --dry-run
 *   node scripts/seed_user_notebook_r2.mjs --csv "path/to/file.csv" --email "user@gmail.com" --worker "https://..." --verify
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  DEFAULT_NOTEBOOK,
  decodeCompactNotebookVault,
  encodeCompactNotebookVault,
  parseImportPayload,
} from '../src/core/vocab_schema.js';
import { DEFAULT_CLOUDFLARE_WORKER_URL } from '../src/core/runtime_config.js';

const DEFAULT_CSV_PATH = 'c:\\Users\\DANGPC\\Downloads\\hanzii-bi (3).csv';
const DEFAULT_EMAIL = 'quycryparis@gmail.com';

function parseCliArgs(argv) {
  const opts = {
    csvPath: DEFAULT_CSV_PATH,
    email: DEFAULT_EMAIL,
    workerUrl: DEFAULT_CLOUDFLARE_WORKER_URL,
    verify: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--verify') {
      opts.verify = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--csv' && argv[i + 1]) {
      opts.csvPath = argv[++i];
    } else if (arg === '--email' && argv[i + 1]) {
      opts.email = argv[++i];
    } else if (arg === '--worker' && argv[i + 1]) {
      opts.workerUrl = argv[++i];
    }
  }
  opts.email = String(opts.email || '').trim().toLowerCase();
  opts.workerUrl = String(opts.workerUrl || DEFAULT_CLOUDFLARE_WORKER_URL).trim().replace(/\/+$/, '');
  return opts;
}

function assertSampleIntegrity(entries, label = 'parsed') {
  const byKey = new Map(entries.map((e) => [e.hanzi_key, e]));
  const hanyu = byKey.get('汉语');
  const kou = byKey.get('口');

  if (!hanyu) {
    throw new Error(`[${label}] Missing expected sample entry "汉语"`);
  }
  if (hanyu.sino_vi !== 'HÁN NGỮ') {
    throw new Error(`[${label}] "汉语" sino_vi mismatch: expected "HÁN NGỮ", got "${hanyu.sino_vi}"`);
  }
  if (!String(hanyu.meaning_vi || '').includes('Hán ngữ')) {
    throw new Error(`[${label}] "汉语" meaning_vi mismatch: got "${hanyu.meaning_vi}"`);
  }

  if (!kou) {
    throw new Error(`[${label}] Missing expected sample entry "口"`);
  }
  if (kou.sino_vi !== 'KHẨU') {
    throw new Error(`[${label}] "口" sino_vi mismatch: expected "KHẨU", got "${kou.sino_vi}"`);
  }
  if (kou.note !== 'Lượng từ chỉ người') {
    throw new Error(`[${label}] "口" note mismatch: expected "Lượng từ chỉ người", got "${kou.note}"`);
  }

  return { hanyu, kou };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const resolvedCsv = path.resolve(opts.csvPath);

  if (!fs.existsSync(resolvedCsv)) {
    throw new Error(`CSV file not found: ${resolvedCsv}`);
  }

  console.log(`[seed-r2] Reading CSV: ${resolvedCsv}`);
  const rawCsv = fs.readFileSync(resolvedCsv, 'utf8');
  const parsed = parseImportPayload(rawCsv, {
    notebook: DEFAULT_NOTEBOOK,
    source: 'hanzii_csv_seed_r2',
  });

  console.log(
    `[seed-r2] Parsed format=${parsed.detected_format}, unique_entries=${parsed.entries.length}, rejected=${parsed.rejected.length}`,
  );
  if (parsed.entries.length === 0) {
    throw new Error('Zero valid entries parsed from CSV — aborting (Zero-Wipe Guard)');
  }

  const samples = assertSampleIntegrity(parsed.entries, 'local_parse');
  const withNotesCount = parsed.entries.filter((e) => e.note && e.note.trim()).length;
  console.log(
    `[seed-r2] Verified samples: 汉语 (${samples.hanyu.sino_vi} -> ${samples.hanyu.meaning_vi.slice(0, 40)}), ` +
    `口 (${samples.kou.sino_vi} | note="${samples.kou.note}"), entries_with_notes=${withNotesCount}`,
  );

  const encoded = encodeCompactNotebookVault(parsed.entries, []);
  const payload = {
    ok: true,
    v: 1,
    format: 'compact-v1',
    email: opts.email,
    count: encoded.count,
    updated_at: new Date().toISOString(),
    source: 'seed_user_notebook_r2',
    customNotebooks: encoded.customNotebooks,
    rows: encoded.rows,
  };

  const jsonBuffer = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzBuffer = zlib.gzipSync(jsonBuffer, { level: 9 });
  const ratio = ((gzBuffer.byteLength / jsonBuffer.byteLength) * 100).toFixed(1);

  console.log(
    `[seed-r2] Encoded ${encoded.count} words -> JSON ${(jsonBuffer.byteLength / 1024).toFixed(1)} KB ` +
    `-> Gzip L9 ${(gzBuffer.byteLength / 1024).toFixed(1)} KB (${ratio}%)`,
  );

  // Verify local round-trip decode before touching network
  const localRoundTrip = decodeCompactNotebookVault(JSON.parse(zlib.gunzipSync(gzBuffer).toString('utf8')));
  if (localRoundTrip.count !== encoded.count) {
    throw new Error(`Local round-trip count mismatch: ${localRoundTrip.count} vs ${encoded.count}`);
  }
  assertSampleIntegrity(localRoundTrip.words, 'local_roundtrip');

  if (opts.dryRun) {
    console.log('[seed-r2] --dry-run enabled; skipping upload to Cloudflare R2 Vault.');
    return;
  }

  const vaultUrl = `${opts.workerUrl}/api/notebook/vault?email=${encodeURIComponent(opts.email)}`;
  console.log(`[seed-r2] Uploading gzipped vault to PUT ${vaultUrl} ...`);

  const putResp = await fetch(vaultUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/gzip',
      'X-Vault-Email': opts.email,
      'X-Word-Count': String(encoded.count),
    },
    body: gzBuffer,
  });

  const putText = await putResp.text();
  if (!putResp.ok) {
    throw new Error(`PUT /api/notebook/vault failed HTTP ${putResp.status}: ${putText}`);
  }
  const putJson = JSON.parse(putText);
  console.log('[seed-r2] Upload OK:', JSON.stringify(putJson));

  if (opts.verify) {
    console.log(`[seed-r2] Verifying GET ${vaultUrl} ...`);
    const getResp = await fetch(vaultUrl, { method: 'GET' });
    if (!getResp.ok) {
      throw new Error(`GET /api/notebook/vault verify failed HTTP ${getResp.status}: ${await getResp.text()}`);
    }
    const compressedHeader = getResp.headers.get('X-Vault-Compressed-Bytes');
    const fetchedData = await getResp.json();
    const decoded = decodeCompactNotebookVault(fetchedData);

    if (decoded.count !== encoded.count) {
      throw new Error(`Remote verify count mismatch: expected ${encoded.count}, got ${decoded.count}`);
    }
    const remoteSamples = assertSampleIntegrity(decoded.words, 'remote_verify');
    console.log(
      `[seed-r2] VERIFY PASSED! count=${decoded.count}, X-Vault-Compressed-Bytes=${compressedHeader}, ` +
      `汉语.sino_vi="${remoteSamples.hanyu.sino_vi}", 口.note="${remoteSamples.kou.note}"`,
    );
  }
}

main().catch((err) => {
  console.error('[seed-r2] ERROR:', err?.message || err);
  process.exit(1);
});
