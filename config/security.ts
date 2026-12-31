import type { SecurityConfig } from '@stacksjs/types'

/**
 * **Services**
 *
 * This configuration defines all of your services. Because Stacks is fully-typed, you may
 * hover any of the options below and the definitions will be provided. In case you
 * have any questions, feel free to reach out via Discord or GitHub Discussions.
 */
export default {
  api: {
    // What to do about a model whose generated store/update/destroy routes have
    // no row-level scoping - no `ownership` config, no `team_id` or `user_id`
    // column, and no explicit `ownership: false`.
    //
    // 'deny' (the default) does not register those routes; 'warn' registers
    // them and names the models at boot, which is the pre-0.75 behaviour. A
    // model restores its writes by saying who owns a row, or by declaring
    // `ownership: false` to say that nothing does. See #2375.
    rowScoping: 'deny',

    // Which models publish the REST API their `useApi` trait describes:
    // 'all' (the default) includes the framework's own models, 'own' only the
    // ones in app/Models, 'none' turns generated model APIs off, and a list
    // of model names picks exactly those (['own', 'Product'] adds one framework
    // model to yours). STACKS_MODEL_APIS overrides it. See #2866.
    models: 'own',
  },

  // Application rate limits (route `.rateLimit()`, `rateLimit()`, the login
  // lockout). `scale` multiplies all of them: keep 1 in production; a test
  // suite can raise it (or set STACKS_RATE_LIMIT_SCALE) rather than turning
  // limits off.
  rateLimit: {
    scale: 1,
  },

  // W12: Trust only the local rpx reverse proxy on this single-host deployment
  trustedProxies: ['127.0.0.1/32', '::1/128'],

  firewall: {
    enabled: true,
    countryCodes: [],
    ipAddresses: [],
    // W9: High enough to allow legitimate RTS multiplayer order bursts (240/min) behind shared NAT
    // while per-route `throttle` middleware protects auth, chat, and write endpoints tightly.
    rateLimitPerMinute: 400,
    useIpReputationLists: true,
    useKnownBadInputsRuleSet: true,
    queryString: [],
    httpHeaders: [],
  },
} satisfies SecurityConfig
