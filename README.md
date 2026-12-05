<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:7F5AF0,100:2CB67D&height=180&section=header&text=shipcheck%20%F0%9F%9A%A2&fontSize=48&fontColor=ffffff&fontAlignY=38" alt="shipcheck" width="100%" />
</p>

<p align="center">
  <b>Is this website ready to launch?</b><br>
  Point it at your build folder and get a clear verdict, a grade from A to F, and the exact fix for everything in the way. Zero dependencies.
</p>

<p align="center">
  <a href="https://velutinous.github.io/shipcheck/demo/"><b>Try the live demo →</b></a> — paste a page and watch the checks run in your browser.
</p>

<p align="center">
  <a href="https://github.com/velutinous/shipcheck/actions/workflows/test.yml"><img src="https://github.com/velutinous/shipcheck/actions/workflows/test.yml/badge.svg" alt="Tests" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-2CB67D" alt="Zero dependencies" />
  <img src="https://img.shields.io/badge/license-MIT-7F5AF0" alt="MIT license" />
  <a href="https://github.com/velutinous/shipcheck/stargazers"><img src="https://img.shields.io/github/stars/velutinous/shipcheck?color=7F5AF0" alt="Stars" /></a>
</p>

---

## Why

Most launch-day embarrassments are small and avoidable: a link that goes nowhere, "lorem ipsum" on the pricing page, a `noindex` tag left over from staging, an API call still pointing at `localhost`, an API key sitting in a public script. They get through because nobody checks the finished build, only the source.

shipcheck reads the folder you are about to publish, exactly as visitors will get it, and tells you what is wrong in plain English. It works with any static site: Astro, Eleventy, Hugo, Next.js export, Vite, or plain HTML.

## Try it

```bash
npx github:velutinous/shipcheck ./dist
```

Sample output:

```
  Not ready  12 pages, 148 files in ./dist
  Grade D  49/100

  HIGH   2 broken links or missing files  [broken-link]
         pricing/index.html → /signup.html, index.html → img/team.jpg
         Fix: Fix the address or add the missing file.

  HIGH   Secret keys are in files that will be public  [leaked-secret]
         assets/app.js (Stripe secret key)
         Fix: Remove the key from the code, load it on the server instead, and revoke the exposed key.

  MEDIUM Images without alt text  [img-no-alt]
         about/index.html (3)
         Fix: Describe each image in its alt attribute. Use alt="" for purely decorative images.

  LOW    No 404 page  [no-404]
         site root
         Fix: Add a 404.html so mistyped addresses get a helpful page.

  2 high, 1 medium, 1 low, 0 info
```

It runs offline by default and never sends your files anywhere. When it finds a secret it names the file and the kind of key, never the key itself.

## A report you can share

```bash
npx github:velutinous/shipcheck ./dist --html report.html
```

One self-contained file with the verdict, the grade and every fix. Send it to a client, attach it to a ticket, or keep it with the build. It follows the reader's light or dark setting.

<p align="center">
  <img src="assets/report.png" alt="A shipcheck report: grade F, not ready, with four high findings listed with their fixes" width="640" />
</p>

## What it checks

| Area | Check | Level |
|---|---|---|
| **Links** | `broken-link` Links, images, scripts and stylesheets that point at files that are not there | high |
| | `broken-external-link` Links to other websites that are gone. Only with `--external` | medium |
| | `dead-link` Links with `href="#"` or no address | low |
| **Config** | `dev-url` `localhost`, `127.0.0.1`, `*.local` or a private-network address left in the shipped files | high |
| **Secrets** | `leaked-secret` AWS, GitHub, Anthropic, OpenAI, Stripe and Slack keys, and private keys, in any public file | high |
| | `private-file` `.env`, `.git/`, database dumps, key files and backups in the build | high |
| | `source-maps` Source maps that expose your original code | info |
| **Search** | `no-title` `duplicate-title` Missing or repeated page titles | high / medium |
| | `no-description` Pages without a meta description | medium |
| | `noindex` `robots-block` Pages or the whole site hidden from search engines | high |
| | `no-social-preview` Home page without Open Graph tags | low |
| | `no-sitemap` No `sitemap.xml` | info |
| **Accessibility** | `no-lang` Pages that do not declare a language | medium |
| | `img-no-alt` Images without alt text | medium |
| | `input-no-label` Form fields without a label | medium |
| | `no-h1` `multiple-h1` Missing or repeated main headings | low |
| **Content** | `placeholder-text` Lorem ipsum, TODO and other filler left on a page | high |
| | `no-viewport` Pages that will not fit phone screens | high |
| | `insecure-asset` Files loaded over plain HTTP | medium |
| | `no-favicon` `no-404` No favicon or 404 page | low |
| **Speed** | `heavy-image` Images over 500 KB | medium |
| | `heavy-script` `heavy-style` Scripts over 500 KB, stylesheets over 200 KB | low |
| | `img-no-size` Images without width and height, which makes pages jump | low |
| | `blocking-script` Scripts in the head that delay the first paint | low |

The score starts at 100. Each high finding costs 20, medium 8, low 3. Info costs nothing.

| Verdict | Meaning |
|---|---|
| **Ready to ship** | Nothing high or medium |
| **Ready after small fixes** | Medium findings, but nothing high |
| **Not ready** | At least one high finding |

## Options

```
shipcheck <folder> [options]

  --json              Print the result as JSON.
  --html <file>       Also save a shareable HTML report to this file.
  --fail-on <level>   Exit with code 1 at this level or worse: high (default), medium, low, none.
  --base <path>       The path the site is served from, when it is not the domain root.
  --external          Also test links to other websites. Uses the network.
  --ignore <ids>      Comma-separated check ids to skip, such as no-sitemap,source-maps.
```

**Links to other websites.** By default shipcheck works offline and only checks links inside your site. Add `--external` and it also visits every outside link. A link is reported as dead only when the page answers 404 or 410, or the domain does not exist. Sites that block automated visitors, rate-limit or answer slowly are listed separately as "could not be confirmed" and never count against your score, so the check does not cry wolf.

**Sites in a subfolder.** A GitHub Pages project site lives at `https://name.github.io/my-repo/`, so its links start with `/my-repo/`. Tell shipcheck with `--base /my-repo/` and those links are checked against your build folder. Links to other parts of the domain are left alone.

Exit codes: `0` ready, `1` findings at the `--fail-on` level or worse, `2` could not run.

## Block bad deploys in CI

Add it after your build step, before the deploy step:

```yaml
- run: npm run build
- uses: velutinous/shipcheck@main
  with:
    folder: dist
    fail-on: high
    # base: /my-repo/     only for sites served from a subfolder
    # ignore: no-sitemap  check ids to skip
    # external: true      also test links to other websites
```

The job fails when something serious is found, and the full report shows on the job's summary page. The action also sets `grade` and `points` outputs.

## Use it from code

```js
import { scan } from "shipcheck";

const result = scan("./dist", { ignore: ["no-sitemap"] });
console.log(result.verdict, result.grade, result.findings);
```

## What it is not

- It checks the files in the folder. It does not open a browser, so it cannot see pages or links that only exist after JavaScript runs.
- It works offline unless you add `--external`. Without it, links to other websites are not tested.
- The accessibility checks cover the common, mechanical mistakes. They do not replace testing with a keyboard and a screen reader.
- The secret scan looks for well-known key formats. A clean result does not prove there are no secrets.

For the live site's security headers and TLS, see [siterisk](https://github.com/velutinous/siterisk).

## Development

```bash
node --test
```

Node 20 or later. No dependencies to install.

## License

MIT
