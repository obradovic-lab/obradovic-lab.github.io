# Obradovic Lab website

The lab's website: Home, Publications, Team (with a page for each current member) and Contact.
It is built with [Jekyll](https://jekyllrb.com) and published with GitHub Pages.

Most of it updates itself. The table below says what needs a person.

| What | How it stays current | What you do |
|---|---|---|
| Publication list | Every night a GitHub Action reads Alex's [ORCID record](https://orcid.org/0000-0002-8009-0186), fetches each paper's details from Crossref, and republishes the site. | Nothing. Make sure new papers reach ORCID (most journals add them automatically once ORCID is linked). |
| Paper types | Each paper is sorted into journal article, preprint or conference abstract from its DOI and Crossref data. Supplementary files, corrections and preprints that were later published are left out. | Nothing, unless a paper is wrong: see *Fixing a paper* below. |
| News: new papers | When the nightly run finds a new journal article from the last six months, it posts "New paper in *Journal*: …" on the home page. | Nothing. |
| News: everything else | Posted from a short form on GitHub. | Open [a new issue → News item](../../issues/new/choose), fill in the date and one or two sentences, and submit. |
| Lab members in bold | Author names are matched against `author_names` in each person's file. | Add a new spelling to `author_names` if one is missed. |
| Each person's papers | Their profile page lists every paper with their name on it, using the same matching. | Nothing. |
| Broken links | Every build checks all internal links and images. If something is broken, the build fails and the live site stays as it was. | Fix what the failed run reports. |

## Everyday tasks

All of these can be done in the GitHub web editor. Each saved change republishes the site within a few minutes.

**Post news.** Use the *News item* issue form (Issues → New issue → News item). Only people with write access to this repository can post. If the form is filled in wrong, the issue gets a comment explaining what to fix; edit the issue, then close and reopen it.
To edit or remove a news item later, edit or delete its file in `_news/`.

**Write a longer article.** For a story that deserves its own page (an award, a competition result, a big paper), add a file to `_articles/`, for example `_articles/award-2027.md`:

```markdown
---
title: The headline
date: 2027-03-02
summary: One sentence shown under the headline.
---
The story, in Markdown. Link to people with [Name](/team/their-file-name/).
```

It is published at `/news/award-2027/`. Then post a short news item that links to it, for example `... [Read the story](/news/award-2027/)`.

**Add a lab member.** Copy a file in `_members/` (for example `erin-white.md`) to `_members/firstname-lastname.md` and change the details. Put their photo in `assets/images/team/` (portrait, 4:5, about 480×600). The file name becomes their page address: `/team/firstname-lastname/`.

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
bundle exec jekyll build && bundle exec htmlproofer _site --disable-external --check-internal-hash
```

## Layout

| Path | Contents |
|---|---|
| `index.html`, `publications.html`, `team.html`, `contact.html` | The four pages |
| `_members/` | One file per person (current and alumni) |
| `_news/` | One file per news item |
| `_articles/` | Longer stories, each with its own page under `/news/` |
| `_data/publications.json` | Generated nightly. Do not edit by hand; use the overrides file |
| `_data/publication_overrides.yml` | Manual fixes for individual papers |
| `_plugins/lab.rb` | Bolding lab members, shortening long author lists, alumni handling |
| `scripts/` | Publication sync and news-form scripts (with tests in `tests/`) |
| `.github/workflows/site.yml` | Nightly sync, news posting, build checks and deployment |
| `assets/` | Stylesheet, publication filters, Inter font (OFL), team photos |
