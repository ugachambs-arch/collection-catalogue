# Contributing

Thanks for your interest! This is a personal DIY project, but improvements are welcome. New category definitions (a tab layout plus Recognition Hints, Field Guide and Value Guidance) are especially useful; share them in an issue.

- **Found a bug or a confusing step?** Open an issue using the *Bug report* template. Include the exact error message and which part of the setup guide you were on.
- **Have an idea?** Open an issue using the *Feature request* template.
- **Want to change code or docs?** Fork the repo, make your change and open a pull request describing what you changed and why.

**Code changes:** edit `src/free-tier/Code.gs`, then run `python3 tools/make_paid_edition.py` to rebuild `src/paid-tier/Code.gs`. The two editions should only ever differ in their banner and edition settings block.

**Never include API keys, spreadsheet IDs, or Drive links in issues or pull requests.**
