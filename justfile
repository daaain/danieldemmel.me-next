# Recipes for danieldemmel.me – run `just` to list them.

default:
    @just --list

# Zenodo archiving (run on the host: needs ZENODO_TOKEN, network and Chrome).
# Add --sandbox to any of these to try it on sandbox.zenodo.org first.

# Create a draft Zenodo record for a post and write its DOI into the frontmatter
zenodo-reserve slug *flags:
    node scripts/zenodo.mjs reserve {{slug}} {{flags}}

# Print the live post to PDF, upload it with the MDX source and publish the record
zenodo-publish slug *flags:
    node scripts/zenodo.mjs publish {{slug}} {{flags}}

# Open a new version of a published record after a substantive edit (the post's DOI stays the same)
zenodo-version slug *flags:
    node scripts/zenodo.mjs version {{slug}} {{flags}}

# Push frontmatter/author changes (e.g. ORCID) to a published record without a new version
zenodo-metadata slug *flags:
    node scripts/zenodo.mjs metadata {{slug}} {{flags}}

# Refresh the project pages' screenshots from what the projects publish on GitHub Pages: all of them, or `just screenshots lima-desktop`.
# Add --check to only say whether any are out of date, as CI does.
screenshots *args:
    node scripts/screenshots.mjs {{args}}
