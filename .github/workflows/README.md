# GitHub Actions

These workflows run on GitHub:

- [CI][CI] checks lint, app and tool types, stx templates, and unit tests on Ubuntu. It imports the checksum-verified demo assets, validates the browser formats, and builds the game. Chrome then checks keyboard construction, speed, pause, save, and reload through the production server. Screenshots and diagnostics are retained as workflow artifacts.
- [Release][Release] generates the changelog and creates a GitHub release for a `v*` tag.
- [Labeler][Labeler] labels pull requests from `.github/labeler.yml`.
- [Deploy][Deploy] ships each push to `main` with `buddy deploy` once CI passes on it. It can also be started by hand.
- [Preview][Preview] deploys configured pull request previews to `pr-<number>.<preview domain>` and removes them when the pull request closes. It skips deployment until preview credentials are configured.

[CI]: ./ci.yml
[Release]: ./release.yml
[Labeler]: ./labeler.yml
[Deploy]: ./deploy.yml
[Preview]: ./preview.yml
