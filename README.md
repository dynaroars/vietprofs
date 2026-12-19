# VietProfs

[VietProfs](https://vietprofs.roars.dev) is a searchable, AI and community-maintained directory of Vietnamese and Vietnamese-diaspora academics, researchers, and scientific leaders outside Vietnam. 

This site is maintained by users all around the world (e.g., [submitting new or editing existing entries](https://vietprofs.roars.dev/submit.html)) _and_ AI bots that continuously validate and update the directory database.


## Development

Use Node.js 24 or newer and install dependencies with `npm ci`.
Run `npm test` to validate the roster, check types, and run unit tests without rewriting files.
Run `npm run build` to generate the site or `npm run test:e2e` to build and test it in Chromium.

After editing the roster or maintenance logs, run `npm run normalize` before testing and review the diff.
This command normalizes schools and advisors, stamps update dates, rewrites maintenance logs, regenerates profile CSS, and formats source files.

## Data and contributions

Thanks to [hieuphay.com](https://hieuphay.com/ban-do-kinh-te-viet-nam/) for an initial dataset of
Vietnamese economists that seeded a batch of entries, and to the many contributors over
LinkedIn and other channels who've suggested corrections and additions.

Scheduled AI routines maintain the roster, each reviewed by an independent nightly auditor; see
[TASKS/AUTOMATION.md](./TASKS/AUTOMATION.md). Existing entries are re-verified in rotation following
[ROSTER_MAINTENANCE.md](./ROSTER_MAINTENANCE.md#periodic-full-roster-refresh).

## License

Code is licensed under [Creative Commons
Attribution-NonCommercial-NoDerivatives 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/).
The roster data is not openly licensed: you may browse it on the site, cite individual facts, and
link to it, but copying, scraping, redistributing, or using it for AI training or commercial
purposes needs written permission. Portraits and the manuscript are not covered. See
[`LICENSE`](./LICENSE) for full terms.
