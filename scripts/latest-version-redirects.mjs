import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, sep } from "node:path";

const LATEST = "latest";

// Old page paths in a release or in `latest/`, mapped to the paths we moved them to in `latest/`
/** @type {Record<string, string>} */
export const MOVED_PAGES = {
  "admin/configuration/2-user-roles": "user/managing-content/0-user-roles",
  "admin/technical/dependency-installation":
    "user/deployment/8-dependency-management",
  "user/managing-content/1b-detecting-current-user":
    "user/content-items/4-detecting-current-user",
};

function* walkPages(dir, baseDir = dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkPages(fullPath, baseDir);
    } else if (entry.isFile() && /\.mdx?$/.test(entry.name)) {
      yield relative(baseDir, fullPath).split(sep).join("/");
    }
  }
}

// `latestRelease` is the version slug, such as `v0-24`, that `latest/` holds.
// `retiredReleases` are the version slugs, such as `v0-1`, that we no longer build.
export function generateLatestVersionRedirects(
  contentDir,
  latestRelease,
  retiredReleases = [],
) {
  const releases = [latestRelease, ...retiredReleases];
  for (const release of releases) {
    if (existsSync(join(contentDir, release))) {
      throw new Error(
        `${release} has its own content directory, so redirects to ${LATEST}/ would overwrite its pages`,
      );
    }
  }
  const versionDir = join(contentDir, LATEST);
  const redirects = {};
  const latestPages = new Set();
  for (const rel of walkPages(versionDir)) {
    const noExt = rel.replace(/\.mdx?$/, "");
    if (noExt === "index") {
      for (const release of releases) {
        redirects[`/${release}`] = `/${LATEST}/`;
      }
      continue;
    }
    const path = noExt.endsWith("/index")
      ? noExt.slice(0, -"/index".length)
      : noExt;
    latestPages.add(path);
    for (const release of releases) {
      redirects[`/${release}/${path}`] = `/${LATEST}/${path}/`;
    }
    const topSegment = path.split("/")[0];
    if (
      existsSync(join(contentDir, topSegment)) ||
      existsSync(join(contentDir, `${topSegment}.mdx`)) ||
      existsSync(join(contentDir, `${topSegment}.md`))
    ) {
      continue;
    }
    redirects[`/${path}`] = `/${LATEST}/${path}/`;
  }
  for (const [oldPath, newPath] of Object.entries(MOVED_PAGES)) {
    if (latestPages.has(oldPath) || !latestPages.has(newPath)) continue;
    redirects[`/${LATEST}/${oldPath}`] = `/${LATEST}/${newPath}/`;
    redirects[`/${oldPath}`] = `/${LATEST}/${newPath}/`;
  }
  for (const release of retiredReleases) {
    for (const [oldPath, newPath] of Object.entries(MOVED_PAGES)) {
      redirects[`/${release}/${oldPath}`] = `/${LATEST}/${newPath}/`;
    }
  }
  return redirects;
}

function renderRedirectHtml(destination) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta http-equiv="refresh" content="0; url=${destination}">
    <link rel="canonical" href="${destination}">
    <title>Redirecting…</title>
  </head>
  <body>
    Redirecting to <a href="${destination}">${destination}</a>.
  </body>
</html>
`;
}

export function latestVersionRedirectsIntegration(
  contentDir,
  latestRelease,
  retiredReleases = [],
) {
  return {
    name: "latest-version-redirects",
    hooks: {
      "astro:build:done": ({ dir }) => {
        const distDir = fileURLToPath(dir);
        const redirects = generateLatestVersionRedirects(
          contentDir,
          latestRelease,
          retiredReleases,
        );
        for (const [source, destination] of Object.entries(redirects)) {
          // Skip when the destination wasn't built (e.g. draft pages) — a
          // redirect stub pointing at a missing page would 404 in production.
          const destPath = join(
            distDir,
            destination.slice(1).replace(/\/$/, ""),
            "index.html",
          );
          if (!existsSync(destPath)) continue;
          const filePath = join(distDir, source.slice(1), "index.html");
          mkdirSync(dirname(filePath), { recursive: true });
          writeFileSync(filePath, renderRedirectHtml(destination));
        }
      },
    },
  };
}
