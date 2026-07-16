# Third-party notices

AccessForge is a branded derivative of **ICJIA File Accessibility Audit**.

- Upstream repository: <https://github.com/ICJIA/file-accessibility-audit>
- Pinned source revision: `42abec6de5dafbfe4229247c21699c16c1ab0b72`
- Upstream version at import: `1.34.0`
- License: MIT
- Copyright notice preserved in `LICENSE`

The precise import record and local fork point are in `upstream.lock.json`. The original MIT notice and permission text must remain with copies or substantial portions of the software.

## JavaScript dependencies

Production and development dependencies are declared in the workspace `package.json` files and resolved exactly by `pnpm-lock.yaml`. They remain copyright of their respective authors and are distributed under their own licenses. Before distributing a binary, container, hosted appliance, or customer source bundle, generate and review the dependency inventory for the exact commit, for example:

```bash
pnpm licenses list --json
```

Do not infer a dependency's license from this summary; preserve the license texts required by the versions actually shipped.

## External and container runtime components

The audit and optional remediation paths may use software installed outside this repository, including Node.js, Chromium/Puppeteer, qpdf, OpenDataLoader, a Java runtime, and veraPDF. Those projects have independent licenses, notices, trademarks, and release policies. The default Docker image installs Chromium and qpdf from Debian packages; the resulting image's package manifest and copyright files are part of the distribution evidence.

OpenDataLoader and veraPDF are not installed or enabled by the default AccessForge container. An operator who adds them is responsible for reviewing their exact distribution terms and including any required notices or source offers.

## Trademarks and claims

AccessForge is not endorsed by ICJIA, W3C, the PDF Association, Adobe, Microsoft, or any standards body. Product output must not be presented as an official certification of WCAG, PDF/UA, ADA, or other legal compliance.

