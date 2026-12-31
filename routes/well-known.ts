import { route } from '@stacksjs/router'
import { androidAssetLinksResponse } from '../app/Actions/WellKnown/AndroidAssetLinksAction'

/**
 * Dynamic `.well-known` discovery endpoints mounted at `/.well-known` via `app/Routes.ts`
 * and explicitly forwarded in `config/server.ts` (`proxy.paths`).
 * Static `.well-known` files (`apple-app-site-association`, `security.txt`) stay in `public/.well-known/`.
 */
route.get('/assetlinks.json', () => androidAssetLinksResponse())
