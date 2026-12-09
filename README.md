# contact-co.github.io
Website for the project Contact CO. Under submission for CVPR.

The page is password-protected until publication. Everything served here is encrypted
client-side (AES-256-GCM, key from PBKDF2-SHA256): `index.html` is only a password form, and the
page bundle and every image and video live in `enc/` as ciphertext.

## Updating the site

The plaintext source lives in `site/`, which is git-ignored and never committed.

```bash
cd site && python3 -m http.server 8000     # edit + preview the plaintext page
cd .. && node tools/encrypt.mjs            # re-encrypt into index.html + enc/ (only changed files are rewritten)
git add index.html enc && git commit && git push
```

The password is read from `--password`, `$CO_SITE_PASSWORD`, or a git-ignored `.site-password` file.
Changing it re-encrypts every file.

## Publishing

When the paper is public, replace the encrypted build with the plaintext one: copy `site/index.html`
and `site/assets/` to the repo root, delete `enc/`, and commit.
