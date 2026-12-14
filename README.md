# Obradovic Lab website

The lab's website: Home, News, Publications, Awards, Team (with a page for each current member) and Contact.
It is built with [Jekyll](https://jekyllrb.com) and published with GitHub Pages.

Most of it updates itself. The table below says what needs a person.

| What | How it stays current | What you do |
|---|---|---|
| Publication list | Every night a GitHub Action reads Alex's [ORCID record](https://orcid.org/0000-0002-8009-0186), fetches each paper's details from Crossref, and republishes the site. | Nothing. Make sure new papers reach ORCID (most journals add them automatically once ORCID is linked). |
| Paper types | Each paper is sorted into journal article, preprint or conference abstract from its DOI and Crossref data. Supplementary files, corrections and preprints that were later published are left out. | Nothing, unless a paper is wrong: see *Fixing a paper* below. |
| News: new papers | When the nightly run finds a new journal article from the last six months, it posts "New paper in *Journal*: …" on the home page. | Nothing. |
| News: everything else | Posted from a short form on GitHub. | Open [a new issue → News item](../../issues/new/choose), fill in the date and one or two sentences, and submit. |
| Paper figures | The nightly run saves the graphical abstract or Figure 1 of each paper and shows it beside the paper. It first looks for a Creative Commons license (in Europe PMC's open-access copy, then in the publisher's record at Crossref) and credits it. For papers without one it takes the figure from the publishers whose image servers it can reach (Elsevier, Springer Nature, JCI), because the lab has decided to show a figure from each of its own papers. Figures are fetched at the publisher's full size where one is served. | Nothing for those. Other publishers refuse automated downloads: see *Papers without a figure* below. |
| Lab members in bold | Author names are matched against `author_names` in each person's file. | Add a new spelling to `author_names` if one is missed. |
| Each person's papers | Their profile page lists every paper with their name on it, using the same matching. | Nothing. |
| Incomplete deployments | After every deployment the live site is compared with the build, file by file. If any file is missing or served empty, the site is built and deployed once more; if that fails too, the run fails and GitHub emails the repository owner. | Nothing, unless you get that email: open Actions → Build and deploy site → Run workflow. |
| Broken links | Every build checks all internal links and images. If something is broken, the build fails and the live site stays as it was. | Fix what the failed run reports. |

## Everyday tasks

All of these can be done in the GitHub web editor. Each saved change republishes the site within a few minutes.

**Post news.** Use the *News item* issue form (Issues → New issue → News item). Only people with write access to this repository can post. If the form is filled in wrong, the issue gets a comment explaining what to fix; edit the issue, then close and reopen it.
To edit or remove a news item later, edit or delete its file in `_news/`.

**Add an award or grant.** Copy an entry in `_data/awards.yml` and change it. The file has two lists, awards and honors and research funding, each shown newest first in the order written.

**Add a lab member.** Copy a file in `_members/` (for example `erin-white.md`) to `_members/firstname-lastname.md` and change the details. Put their photo in `assets/images/team/` (portrait, 4:5, about 480×600); if `photo:` is left empty, their initials are shown instead. The file name becomes their page address: `/team/firstname-lastname/`.

```yaml
---
name: Jane Doe
role: member            # pi or member
status: current         # current or alumni
title: PhD Student
order: 5                # position on the Team page
photo: /assets/images/team/jane-doe.jpg
author_names:           # how their name appears in author lists
  - Jane Doe
  - Jane A. Doe
links:                  # leave any of these empty
  website:
  linkedin:
  email:
  orcid:                # just the iD, e.g. 0000-0000-0000-0000
  scholar:              # just the user id from the Google Scholar URL
  github:               # just the username
---
A short bio, written in the third person.
```

**Move someone to alumni.** In their file change `status: current` to `status: alumni`, and add where they are now and a link to their profile:

```yaml
status: alumni
now: PhD program, Stanford University
link: https://www.linkedin.com/in/...
```

Alumni are listed by name on the Team page. Their name links to `link`, and they no longer get their own page.

**Fixing a paper.** Add an entry to `_data/publication_overrides.yml`, keyed by DOI, to hide a paper or correct its type, title, venue or date. If a paper is missing from ORCID, add its DOI under `publications.extra_dois` in `_config.yml`. Then run the workflow by hand (Actions → Build and deploy site → Run workflow), ticking *Re-fetch all paper details* if you changed a title, venue or date.

**Papers without a figure.** `_data/figures.json` records, for every paper, either the figure or the reason there is none. Almost always the reason is that the publisher's site refuses automated downloads (AACR, Science, Wiley, ASCO, bioRxiv and medRxiv all do). Add the figure by hand:

1. Get Figure 1 or the graphical abstract as an image file, as large as you can: save it from the article page, or take it out of the PDF.
2. Run `python scripts/add_figure.py DOI path/to/figure.png`. Add `--label "Graphical abstract"` if it is not Figure 1, and `--license "CC BY 4.0"` if the paper has a Creative Commons license.
3. Commit the changes it makes (`_data/figures_manual.yml` and two images in `assets/images/papers/manual/`).

A figure added by hand replaces the automatic one, so this is also the way to supply a sharper original; if it is the same picture, the automatic figure's license is kept. `python scripts/add_figure.py DOI --remove` undoes it.

**Which papers get a figure.** `publications.figures_without_open_license` in `_config.yml` is on: the lab shows a figure from each of its own papers, credited to the article. Turn it off to show figures only where a Creative Commons license allows it; the others are then listed text-only. If a paper is reported as *license unclear* (the publisher's record gives a Creative Commons license but also says "all rights reserved"), its figure is shown without a license credit; to credit the license, check the article page and add the DOI to `publications.open_license_confirmed`.

To fetch every figure again (for example after changing the stored size), run `python scripts/update_figures.py --refresh`.

## The home page experience

A first visit to the home page opens with a full-screen film: about a minute, no controls but Skip, the story told in large titles set into the picture. It ends by settling into the page; Skip, Escape or scrolling does the same at any time. It plays once per browser session, and "Watch full screen" on the page replays it.

On the page itself the same 3D illustration of a tumor plays by itself: a ten-chapter tour from the tissue, to the synapse between a CD8⁺ T cell and a tumor cell, to a macrophage and its neighbors, to the same cells in expression space, and into a regulatory T cell's regulatory network. It loops. The visitor can pause it, jump to any chapter, or take over and explore freely; scrolling down the page freezes it, and scrolling back resumes it. It is drawn entirely in code. No patient data is involved.

| To change | Edit |
|---|---|
| The wording in the captions and panels | `COPY` near the top of `assets/js/experience.js` (`COPY.tour` for the tour's captions). Every scientific statement is there, with its citation. |
| The film: its shots, their order, timing and titles | `FILM` in the same file |
| The tour: its chapters, their order, and how long each stays | `CHAPTERS` in the same file |
| Cell types, their colors, sizes and counts | `TYPES` and the `place(...)` calls in the same file |
| Layout and styling of the overlays | The "Experience" section of `assets/css/main.scss` |
| The lab name and subtitle over the scene | `_includes/experience.html` |

Visitors without WebGL, and everyone until the script has loaded, see a still image instead (`assets/images/experience-poster.jpg`). After changing how the opening view looks, regenerate it:

```sh
npm ci && npx playwright install chromium   # first time only
bundle exec jekyll build && npm run poster
```

To get the film as a video file (for press, talks or social media), record it frame by frame; this needs ffmpeg and takes about 25 minutes:

```sh
bundle exec jekyll build && npm run film -- film.mp4        # 1920×1080 at 60 frames per second
```

It writes `film.mp4` (a near-lossless master) and `film-final.mp4` (fades to black at the end, sized to share). Add `--scale 2` for 3840×2160 or `--clean` to leave out the titles. The Skip button and progress line are not recorded.

With the "reduce motion" system setting on, there is no film, nothing plays until the visitor asks, and there is no camera drift. The experience stops when scrolled out of view or in a background tab, and lowers its resolution on devices that cannot keep up. Browser tests in `tests/e2e/` cover the film (full screen, skipping, running to its end, replay), the tour (auto-advance, pause, jumping, freezing on scroll), taking over by dragging, every route in free exploration, the phone layout, reduced motion and the no-WebGL fallback; they run on every push.

## Setup (once)

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. Make sure the branch with this code is the repository's default branch. The site is only published from the default branch, and the nightly sync runs there.
3. Open **Actions → Build and deploy site → Run workflow** once to publish the first version.

## Working on the site locally

Requires Ruby 3.3 and Python 3.10 or newer.

```sh
bundle install
bundle exec jekyll serve            # http://localhost:4000

pip install -r scripts/requirements.txt
python -m unittest discover tests   # tests for the publication and news scripts
python scripts/update_publications.py   # refresh _data/publications.json now

npm ci && npx playwright install chromium
bundle exec jekyll build && npm run test:e2e   # browser tests for the home page experience
bundle exec jekyll build && bundle exec htmlproofer _site --disable-external --check-internal-hash
```

## Layout

| Path | Contents |
|---|---|
| `index.html`, `news.html`, `publications.html`, `awards.html`, `team.html`, `contact.html` | The pages |
| `_data/navigation.yml` | The menu, in order |
| `_data/awards.yml` | Awards, honors and research funding |
| `_members/` | One file per person (current and alumni) |
| `_news/` | One file per news item |
| `_data/publications.json` | Generated nightly. Do not edit by hand; use the overrides file |
| `_data/publication_overrides.yml` | Manual fixes for individual papers |
| `_data/figures.json`, `assets/images/papers/` | Generated: one figure per openly licensed paper. Do not edit by hand |
| `_data/figures_manual.yml`, `assets/images/papers/manual/` | Figures added by hand with `scripts/add_figure.py` |
| `_plugins/lab.rb` | Bolding lab members, shortening long author lists, alumni handling |
| `scripts/` | Publication sync and news-form scripts (with tests in `tests/`) |
| `.github/workflows/site.yml` | Nightly sync, news posting, build checks and deployment |
| `assets/` | Stylesheet, publication filters, the home page experience (`js/experience.js`, with three.js in `vendor/`, MIT), Inter font (OFL), team photos |
| `tests/e2e/`, `package.json` | Browser tests for the experience (Playwright) |
