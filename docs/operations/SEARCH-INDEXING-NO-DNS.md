# Search indexing without DNS access

This plan prepares the public site for search discovery without claiming that indexing can be forced or completed instantly. No DNS records, domain settings, hosting settings, or production services are changed by this document.

## What is prepared in the repository

- `public/robots.txt` allows public pages and advertises the XML sitemap while keeping API and authentication routes out of crawler discovery.
- `public/sitemap.xml` lists canonical public pages on the existing hostname only.
- Public HTML pages now have page-specific titles/descriptions, canonical URLs, and Open Graph metadata.
- The homepage exposes conservative `Organization`, `WebSite`, and `SoftwareApplication` JSON-LD. It does not claim a price, uptime SLA, or guaranteed provider capability.
- `public/llms.txt` is a compact machine-readable overview for tools that choose to consume this emerging convention. It is not a formal search-engine indexing protocol.
- An IndexNow key file and a GitHub Actions workflow are prepared. The workflow is restricted to pushes on `main` (plus manual dispatch); it will not submit URLs from feature branches. IndexNow can notify participating engines that public URLs changed, but does not guarantee crawling, indexing, ranking, or inclusion in AI answers.

## Google Search Console without DNS

Use a **URL-prefix property**, not a Domain property:

1. Open Google Search Console and add `https://pongy-ai.devs.surf/` as a URL-prefix property.
2. Select the HTML-tag verification method.
3. Copy the exact `google-site-verification` token generated for the account.
4. Add that exact token inside the homepage `<head>`, publish the file, and complete verification in Search Console.
5. Submit `https://pongy-ai.devs.surf/sitemap.xml` in the Sitemaps section.

Google documents HTML-tag verification for URL-prefix properties. A Domain property requires DNS verification, so it is not appropriate when DNS is unavailable. The verification token is user/account-specific and must not be guessed or invented. The site owner must supply it before it can be added.

## Bing Webmaster Tools

Add the existing HTTPS URL as a site, use a supported verification method available to the account, and submit the same sitemap. The repository's IndexNow workflow can send public page updates after the branch reaches `main`; inspect the IndexNow report in Bing Webmaster Tools to see whether submissions were received.

## AI assistants and browser discovery

The repository includes consistent public page metadata, crawlable links, a sitemap, and `llms.txt`. These help software that reads public web pages understand the product and navigate official references. There is no universal registration switch that makes every AI assistant discover or recommend a website. Search ranking and AI citations depend on external crawlers, independent sources, freshness, content quality, and each service's policies.

## Remaining operator action

A user with access to the Google/Bing webmaster accounts should complete URL-prefix/site ownership verification. If the owner of the `devs.surf` DNS zone is not the project team, the team cannot publish DNS TXT records or transfer the existing custom hostname to another host.
