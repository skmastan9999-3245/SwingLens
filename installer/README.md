# SwingLens Windows runner

This build is for the existing private SwingLens project. It expects the V7 folder under the signed-in user's profile, including nse_symbols.txt, swinglens_preferences.json with client, and swinglens_fyers_data.py with a literal SERVICE name. It reads the saved V7 FYERS access token and the V8.2 SwingLens Cloud credential in Windows Credential Manager. The latter is a privileged project secret. Install only on the trusted owner PC. Web authentication is independent of those local credentials.

## Repository owner setup

1. Create a random 32-byte signing seed locally with a trusted cryptographic random generator. Encode the 32 bytes as standard Base64. Keep a secure backup with the owner. Never share it in chat or commit it. Use the same key for all future releases.
2. Save it as the [Actions secret](https://github.com/skmastan9999-3245/SwingLens/settings/secrets/actions/new) named `SWINGLENS_RELEASE_SEED_B64`. Protect the main branch and restrict release workflow changes to trusted maintainers.
3. Open [Windows runner](https://github.com/skmastan9999-3245/SwingLens/actions/workflows/runner.yml) and run on main. Future runner changes on main automatically trigger tests and publishing. The workflow adds its run number to the patch in installer/VERSION, so a new worker gets a new version without manual edits. The release tag is immutable by convention. Never reuse a published version.
4. Download SwingLensSetup.exe only from the private [repository releases](https://github.com/skmastan9999-3245/SwingLens/releases). The installer is the trust anchor. Check its SHA-256 against the release record. Payload signing is separate from Windows Authenticode. This project does not supply an Authenticode certificate.

## Once on the PC

Stop the old scanner and install under your own Windows account. Open **SwingLens Runner** from Start. Set a fine-grained GitHub token with read-only Contents permission on this repository only. Use **Save, start and check**. The private feed token is stored in Windows Credential Manager. It can be removed or replaced from the same settings screen. Use **Open dashboard** to pair this browser. Allow access to the local network if your browser asks. Signing out forgets the browser pairing.

The runner starts at sign-in. Stop runner disables launch until you use Save, start and check again. Pause scanner keeps the local cache accessible. The original V7 database is copied using SQLite online backup on first launch. Separate state and logs are in %LOCALAPPDATA%\\SwingLens\\State. Uninstall leaves user data intact. Remove the update token through Settings before uninstalling.

## Recovery

Updates are checked at startup and every six hours. They replace signed worker code only. Runtime, bootstrap or trust-key changes require a new trusted installer. Valid updates are staged in parallel with the running worker. The launcher verifies the exact signed manifest, size, file list and SHA-256. It requires the new worker to acknowledge readiness after local checks within two minutes and stay alive for 20 seconds. Network reachability and provider login are separate indicators. Failed or interrupted trials select the previous verified version. Publish a higher version to retry. Never edit active.json by hand. A corrupt confirmed slot or changed trust anchor fails closed and requires operator recovery.
