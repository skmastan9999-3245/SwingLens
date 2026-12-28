# SwingLens V9 — Part 1 infrastructure
This is a draft upgrade, not a published Windows release. Java 21 is bundled with the candidate.
No Python, Swing UI, or Java Access Bridge is required. Read-only FYERS market data; no orders.

## Windows installation and migration
- The unsigned Windows CI installer is an internal acceptance-test candidate, not a production download.
- It uses a separate per-user `%LOCALAPPDATA%\SwingLens\JavaV9` application and `StateV9` data folder.
- The installer writes the V8's existing stop marker, waits for the loopback port to clear, snapshots existing SQLite history/budget (V8's managed cache preferred, otherwise V7), and preserves the original cache. An available V7 symbol file is preferred; otherwise existing cache symbols are used. A missing universe is a setup error, not a fabricated NSE list.
- Exact current-user vault entries are migrated where supported. No vault enumeration, legacy Python execution, plaintext secret files, or Supabase service credential access. If the V7 SERVICE isn't a recognized literal or the token expired, the Windows FYERS credential shortcut saves a fresh token via DPAPI. The browser and Windows FYERS connections remain separate.
- Per-user scheduled task at logon supervises a headless worker. Pairing opens the existing production URL, and preserves the valid existing browser token. Only a paired browser at the production origin may access the loopback bridge. V9 uses its dedicated 127.0.0.1:48639 port, so a V8 process on 48631 cannot impersonate or block V9. Fresh V9 installations generate an independent pairing key; existing V9 keys remain intact. Start → SwingLens V9 - Pair dashboard starts/reconnects V9 and opens the production dashboard. The worker-only ZIP is not an installer. Use the installer artifact from the Java Runner V9 integration workflow, unzipping SwingLensJavaSetup.exe; unsigned CI candidates are for acceptance testing only.
- Uninstall stops V9 but leaves StateV9 and legacy data. To revert manually, uninstall V9, then use V8 settings to resume V8; it retains its original cache and vault entries.

## Update trust / private release
The V9 supervisor checks a dedicated `java-runner-v9.x.y` channel; it never executes V8 payloads.
A V9 Ed25519 X.509 DER public key must be built into the installer as `java-runner/release-v9.pub`.
Without the pinned key, checks are disabled. With the key, a DPAPI-protected read-only repository token is required.
The release must include `java-v9-manifest.json`, `java-v9-manifest.sig`, and `java-v9-worker.jar`.
Manifest fields: product=SwingLensJava, platform=windows-x64, protocol=1, version=9.x.y, size, sha256; signature is raw 64-byte Ed25519 over exact manifest bytes. Private authorization is sent only to the GitHub API, not redirected asset storage.
The worker is verified before launch; the active journal stays on the previous version until the candidate binds the bridge and remains alive. A rejected candidate's version floor prevents replay. Worker crash triggers supervised restart; startup rollback retains the previous worker, and repeated early crash can fall back to bundled 9.0.0.
Do not use the fixture signing key in production. Production V9 signing identity, signed Windows installer and authenticated feed publication are separate release gates.

## Verification
`mvn -B -f java-runner/pom.xml verify`, then `java -jar java-runner/target/runner-9.0.0-SNAPSHOT.jar --self-test`.
Windows CI also packages a self-contained runtime, tests its DPAPI fixture, signed artifact tamper rejection, migration, bridge authorization/history/control, invalid signed worker rollback and post-crash restart, and compiles the installer.
Actual install on the user's Windows PC, existing vault format/live FYERS authorization, signed remote update and production web origin must still be confirmed before production rollout.

The manual `V9 signed release preparation` workflow is deliberately restricted to main and the protected `swinglens-v9-release` environment. Configure the new V9 key as `SWINGLENS_V9_SIGNING_PKCS8_B64` (secret, Ed25519 PKCS#8 DER) and its matching `SWINGLENS_V9_PUBLIC_X509_B64` (variable, X.509 DER). It builds, tests and signs the worker, then uploads candidate assets; it never creates a GitHub release or deploys to Vercel. Windows Authenticode signing, release review, and publication remain release-stage actions.

After the first trusted V9 release, the `V9 automatic signed worker update` workflow runs on V9 worker changes pushed to production main, tests the exact worker, signs it in the protected release environment, increments the stable V9 version and publishes with `--latest=false` to preserve the legacy V8 release feed. Installed V9 supervisors check every five minutes (plus startup/manual request), defer switches while a portfolio job runs, and reject unsigned, older, tampered, or unhealthy workers. A draft push never publishes. A trusted bootstrap with the matching pinned key must exist before automatic publishing starts.
