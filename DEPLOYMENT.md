# SwingLens V8.3 deployment

The stable URL is https://swinglens-two.vercel.app/. Vercel tracks main. Its build runs the JavaScript tests and builds the dashboard with a revision marker. Signed-in idle tabs check for a change every 90 seconds. Reload once when moving from the old UI. Preserve the production VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY and the existing RLS tables including app_users. Keep service credentials out of the frontend.

## FYERS

Create a non-trading individual app for the owner in the [FYERS dashboard](https://fyers.in/web/api-dashboard/user-apps). Set the exact redirect URL to https://swinglens-two.vercel.app/api/fyers. Leave the PC app intact. Use the FYERS tab for login. Vercel handles the authorization code, the temporary app ID hash and the session cookie. Protect access to deployment logs and never log credentials, callback parameters, cookies or request bodies. The broker session is associated with the approved SwingLens user in this browser. A reload rechecks a quote. FYERS requires daily authorization. A PC heartbeat and browser authorization are independent.

## Research

Run Backtest with a small selection first. Prices and the latest test are cached in IndexedDB on that device. Use tested strategy selects a completed test for the Breakout scanner. It refreshes plans on a new completed weekday when the scanner is open. Check the actual data date for exchange holidays and missing history. Multibagger research screens the most recent test by momentum and turnover. It cannot predict future returns. This application places no orders.

## Windows

See [runner setup](installer/README.md). The [first-release helper](https://swinglens-two.vercel.app/release-setup.html) is optional. Use it only for a new signing key on a trusted device. The production release requires SWINGLENS_RELEASE_SEED_B64. A successful compile without this secret leaves the release unpublished. Check that the private GitHub release includes SwingLensSetup.exe and the signed worker assets. Test installation, PC pairing, receiving a heartbeat, checking for updates and reading the local cache on the owner's Windows PC before retiring the prior scanner.

The runner reuses the saved V7 broker credentials and V8.2 cloud credential. Published worker releases update automatically on configured PCs. Initial installation and changes to the trusted launcher, Python runtime or signing key require the installer. The runner synchronizes cloud quotes, provisional intraday signals and status. Backtests use the local cache, and finalized daily plans are separate from provisional signals.
