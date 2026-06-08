# Ats-resolver for Job Feed Builder Project

A small script that figures out which Applicant Tracking System (ATS) a company
uses and returns the exact public API endpoint to pull its open roles from.

Built while job hunting in the Netherlands, where checking 60+ company career
pages by hand got old fast. You give it a list of company names; it probes the
public, no-auth feeds of seven ATSs and tells you which one each company is on.

No scraping, no login, no proxy. These are the same public endpoints a
company's own careers page calls from the browser.

## Supported ATSs

Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, Personio.

Companies on Workday or fully custom career sites have no open feed, so they are
reported as unresolved rather than guessed at.

## Use

Needs Node 18+ (uses global `fetch`).

```bash
node resolve-ats.mjs > targets.js
```

It prints a ready-to-use array of `{ company, ats, slug }` for everything it
resolves, plus an unresolved list. Edit the `companies` array at the top to your
own targets. Verified companies can be pinned in `overrides` to skip probing.

## Why

This feeds a job-feed automation I built in n8n: resolve the ATS, pull the open
roles, filter by location and keywords, write matches to a sheet. Sharing the
resolver piece in case it saves someone else the manual page-checking.

## License

MIT
