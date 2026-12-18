# Future advertising for public landlord guides

Advertising is disabled. No ad client, auction, tracking pixel or blank placement ships with the landlord dashboard.

## Separate the two sites

Publish useful, original guides such as a move-in checklist, a printable inspection guide or a rent calendar on a different origin with its own build, CSP, hosting and service worker. Link to the app with a clean URL. Keep Firebase Auth, database access, app analytics, shared cookies, session replay and customer data out of the publishing site. Use host-only cookies. Do not put names, IDs, bill amounts, address details, search strings or account status into URLs or ad requests. Do not pass identifiers between sites.

Keep login, verification, password recovery, forms, support, dashboards, receipts, tenant details, private reports, exports and print layouts ad-free. Keep the application CSP restrictive. Run `node scripts/check-ad-boundary.mjs dist firebase.json` on each production build. This smoke check detects common tags and CSP changes. Also inspect network traffic with a clean browser and a signed-in test account.

## Public placement plan

- Begin with one clearly labelled Advertisement after the second substantial section of a guide, away from navigation, calls to action and inputs. Plan for a 300 × 250 creative where it fits. Reserve dimensions when enabled. Keep the article readable if ads are blocked, slow, declined or empty.
- The publisher can later choose off, AdSense or a Prebid.js auction with an ad server. Start off. Use a single owner per placement and never fire both paths for the same impression. Separate direct sponsorship from auctions. Never click live ads during QA.
- For AdSense, obtain site approval for the actual content and configure a manual unit only on approved pages. Review [placement rules](https://support.google.com/adsense/answer/1346295) and [ads.txt guidance](https://support.google.com/adsense/answer/12171612). Use the publisher's actual seller IDs, coordinated with the root domain operator.
- For header bidding, secure demand agreements first. Configure only contracted adapters, sizes, floors, bid timeout, an ad server line-item setup, consent modules and a no-bid path. See [Prebid publisher configuration](https://docs.prebid.org/dev-docs/publisher-api-reference/setConfig.html). Do not send first-party identifiers or arbitrary page metadata. Compare actual net revenue to load time and user retention before widening traffic.
- Review applicable privacy disclosures, consent requirements and provider rules before loading vendor code. Default to no requests when required consent is missing or unresolved. Test rejected consent, withdrawal, ad blockers, timeouts, mobile overflow, policy headers, cumulative layout shift and a kill switch that stops network requests. Audit requests and storage for unexpected identifiers. Keep a separate publisher deployment rollback.

No publisher accounts, ad approvals, traffic thresholds, revenue or paid services are assumed.
