#!/usr/bin/env node
/**
 * Post-submit: wait until an iOS build is ASC-VALID, assign it to the Public
 * TestFlight group, ensure Beta App Review, wait until external IN_BETA_TESTING
 * and the Public group lists the build. Uses EXPO_TOKEN + EAS ASC API key.
 *
 * Usage:
 *   node scripts/tf-public-assign.mjs <eas-build-id|asc-build-id|CFBundleVersion>
 *   TF_PUBLIC_ONLY=1  — remove other builds from Public after assign (latest-only)
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const EXPO_TOKEN = process.env.EXPO_TOKEN;
const APP_ID = 'e3fc4578-dcc0-44a6-a242-23af1e9e637f';
const BUNDLE = 'com.greatta1998.zenmessage';
const PUBLIC_NAME = process.env.TF_PUBLIC_GROUP || 'Public';
const TARGET = process.argv[2];
const PUBLIC_ONLY = process.env.TF_PUBLIC_ONLY === '1';
const POLL_MS = Number(process.env.TF_POLL_MS || 15000);
const MAX_MS = Number(process.env.TF_WAIT_MS || 45 * 60 * 1000);

if (!EXPO_TOKEN) {
  console.error('tf-public-assign FAIL: EXPO_TOKEN required');
  process.exit(2);
}
if (!TARGET) {
  console.error('usage: tf-public-assign.mjs <eas-build-id|asc-build-id|build-number>');
  process.exit(2);
}

async function gql(query, variables) {
  const res = await fetch('https://api.expo.dev/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${EXPO_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors?.length) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function resolveAscKey() {
  const data = await gql(`
    query($appId: String!) {
      app { byId(appId: $appId) { ownerAccount { name } } }
    }
  `, { appId: APP_ID });
  const accountName = data.app.byId.ownerAccount.name;
  const keys = await gql(`
    query($accountName: String!) {
      account { byName(accountName: $accountName) {
        appStoreConnectApiKeys { id keyIdentifier name }
      }}
    }
  `, { accountName });
  const list = keys.account.byName.appStoreConnectApiKeys || [];
  if (!list.length) throw new Error('no ASC API keys on Expo account');
  const keyMeta = list.find((k) => /submit/i.test(k.name || '')) || list[0];
  const full = await gql(`
    query($id: ID!) {
      appStoreConnectApiKey { byId(id: $id) { issuerIdentifier keyIdentifier keyP8 } }
    }
  `, { id: keyMeta.id });
  return full.appStoreConnectApiKey.byId;
}

async function resolveEasBuildNumber(easBuildId) {
  // eas-cli not required: Expo GraphQL builds.byId
  try {
    const data = await gql(`
      query($id: ID!) {
        builds { byId(buildId: $id) { id appBuildVersion platform status } }
      }
    `, { id: easBuildId });
    const b = data.builds?.byId;
    if (b?.appBuildVersion) return String(b.appBuildVersion);
  } catch {
    /* fall through — may already be ASC id / build number */
  }
  return null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  // Prefer project-local @expo/apple-utils via eas-cli npx cache, then node_modules
  let Token; let App;
  const candidates = [
    '@expo/apple-utils',
    `${process.env.HOME}/.npm/_npx/6bc7bae5c2059953/node_modules/@expo/apple-utils`,
    `${process.env.HOME}/.npm/_npx/e25a38a8cc65d08e/node_modules/@expo/apple-utils`,
  ];
  let loaded = null;
  for (const p of candidates) {
    try {
      loaded = require(p);
      break;
    } catch {
      /* try next */
    }
  }
  if (!loaded) {
    console.error('tf-public-assign FAIL: install/run once: npx eas-cli@latest --version (needs @expo/apple-utils)');
    process.exit(1);
  }
  ({ Token, App } = loaded);

  const key = await resolveAscKey();
  const context = {
    token: new Token({
      key: key.keyP8,
      keyId: key.keyIdentifier,
      issuerId: key.issuerIdentifier,
      duration: 1200,
    }),
  };
  const app = await App.findAsync(context, { bundleId: BUNDLE });
  if (!app) throw new Error(`ASC app not found for ${BUNDLE}`);

  let wantVersion = null;
  let wantAscId = null;
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(TARGET) && TARGET.includes('-')) {
    // Could be EAS build id or ASC build id — try EAS first
    wantVersion = await resolveEasBuildNumber(TARGET);
    if (!wantVersion) wantAscId = TARGET;
  } else if (/^\d+$/.test(TARGET)) {
    wantVersion = TARGET;
  } else {
    wantAscId = TARGET;
  }

  const started = Date.now();
  let build = null;
  while (Date.now() - started < MAX_MS) {
    const jwt = await context.token.getToken();
    const h = { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' };
    const q = wantAscId
      ? `https://api.appstoreconnect.apple.com/v1/builds/${wantAscId}?include=buildBetaDetail,betaAppReviewSubmission`
      : `https://api.appstoreconnect.apple.com/v1/builds?filter[app]=${app.id}&filter[version]=${wantVersion}&include=buildBetaDetail,betaAppReviewSubmission&sort=-uploadedDate&limit=1`;
    const res = await fetch(q, { headers: h });
    const json = await res.json();
    const row = wantAscId ? json.data : json.data?.[0];
    if (!row) {
      console.log(`tf-public-assign: waiting for ASC build ${wantVersion || wantAscId}…`);
      await sleep(POLL_MS);
      continue;
    }
    const detail = (json.included || []).find((i) => i.type === 'buildBetaDetails');
    const review = (json.included || []).find((i) => i.type === 'betaAppReviewSubmissions');
    const proc = row.attributes.processingState;
    console.log(
      `tf-public-assign: build ${row.attributes.version} id=${row.id} processing=${proc}` +
        ` encryption=${row.attributes.usesNonExemptEncryption}` +
        ` internal=${detail?.attributes?.internalBuildState || '—'}` +
        ` external=${detail?.attributes?.externalBuildState || '—'}` +
        ` review=${review?.attributes?.betaReviewState || '—'}`,
    );
    if (proc !== 'VALID') {
      await sleep(POLL_MS);
      continue;
    }
    build = { row, detail, review, h };
    break;
  }
  if (!build) {
    console.error('tf-public-assign FAIL: timed out waiting for VALID');
    process.exit(1);
  }

  const jwt = await context.token.getToken();
  const h = { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' };
  const buildId = build.row.id;
  const version = build.row.attributes.version;

  // Resolve Public group
  const groupsRes = await fetch(
    `https://api.appstoreconnect.apple.com/v1/apps/${app.id}/betaGroups?limit=50`,
    { headers: h },
  );
  const groupsJson = await groupsRes.json();
  const publicGroup = (groupsJson.data || []).find((g) => g.attributes.name === PUBLIC_NAME);
  if (!publicGroup) {
    console.error(`tf-public-assign FAIL: beta group "${PUBLIC_NAME}" not found`);
    process.exit(1);
  }

  // Assign to Public (idempotent)
  const add = await fetch(
    `https://api.appstoreconnect.apple.com/v1/betaGroups/${publicGroup.id}/relationships/builds`,
    {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ data: [{ type: 'builds', id: buildId }] }),
    },
  );
  if (add.status !== 204 && add.status !== 409) {
    const t = await add.text();
    // 409 / already assigned is fine; other errors fail
    if (add.status !== 409) {
      console.error(`tf-public-assign FAIL: assign Public HTTP ${add.status}: ${t}`);
      process.exit(1);
    }
  }
  console.log(`tf-public-assign: assigned build ${version} → group ${PUBLIC_NAME}`);

  // Beta App Review if not already approved / waiting
  const reviewState = build.review?.attributes?.betaReviewState;
  if (!reviewState || reviewState === 'REJECTED') {
    const sub = await fetch('https://api.appstoreconnect.apple.com/v1/betaAppReviewSubmissions', {
      method: 'POST',
      headers: h,
      body: JSON.stringify({
        data: {
          type: 'betaAppReviewSubmissions',
          relationships: { build: { data: { type: 'builds', id: buildId } } },
        },
      }),
    });
    const body = await sub.json().catch(() => ({}));
    if (sub.status !== 201 && sub.status !== 409) {
      console.error(`tf-public-assign FAIL: beta review submit HTTP ${sub.status}: ${JSON.stringify(body)}`);
      process.exit(1);
    }
    console.log(`tf-public-assign: beta app review submitted (${body.data?.attributes?.betaReviewState || sub.status})`);
  }

  // Optional: Public latest-only
  if (PUBLIC_ONLY) {
    const listed = await fetch(
      `https://api.appstoreconnect.apple.com/v1/betaGroups/${publicGroup.id}/builds?limit=50`,
      { headers: h },
    );
    const listedJson = await listed.json();
    const others = (listedJson.data || []).filter((b) => b.id !== buildId).map((b) => ({ type: 'builds', id: b.id }));
    if (others.length) {
      const del = await fetch(
        `https://api.appstoreconnect.apple.com/v1/betaGroups/${publicGroup.id}/relationships/builds`,
        { method: 'DELETE', headers: h, body: JSON.stringify({ data: others }) },
      );
      console.log(`tf-public-assign: Public latest-only removed ${others.length} older build(s) HTTP ${del.status}`);
    }
  }

  // Wait until installable on Public
  while (Date.now() - started < MAX_MS) {
    const detailRes = await fetch(
      `https://api.appstoreconnect.apple.com/v1/builds/${buildId}/buildBetaDetail`,
      { headers: h },
    );
    const detailJson = await detailRes.json();
    const attrs = detailJson.data?.attributes || {};
    const pubRes = await fetch(
      `https://api.appstoreconnect.apple.com/v1/betaGroups/${publicGroup.id}/builds?limit=50`,
      { headers: h },
    );
    const pubJson = await pubRes.json();
    const onPublic = (pubJson.data || []).some((b) => b.id === buildId);
    const reviewRes = await fetch(
      `https://api.appstoreconnect.apple.com/v1/builds/${buildId}/betaAppReviewSubmission`,
      { headers: h },
    );
    const reviewJson = await reviewRes.json();
    const rev = reviewJson.data?.attributes?.betaReviewState || '—';
    console.log(
      `tf-public-assign: wait installable onPublic=${onPublic} internal=${attrs.internalBuildState || '—'}` +
        ` external=${attrs.externalBuildState || '—'} review=${rev}`,
    );
    if (
      onPublic &&
      attrs.externalBuildState === 'IN_BETA_TESTING' &&
      (rev === 'APPROVED' || rev === '—')
    ) {
      const link = publicGroup.attributes.publicLink;
      console.log(
        `tf-public-assign PASS build=${version} asc=${buildId} public=${PUBLIC_NAME}` +
          (link ? ` link=${link}` : ''),
      );
      return;
    }
    // If review still waiting, keep polling (Apple often auto-approves subsequent builds)
    await sleep(POLL_MS);
  }
  console.error('tf-public-assign FAIL: timed out waiting for Public installable state');
  process.exit(1);
}

main().catch((e) => {
  console.error('tf-public-assign FAIL:', e.message || e);
  process.exit(1);
});
