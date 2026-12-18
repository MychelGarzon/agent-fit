# Holdout cases

`cases.json` holds ten posts from the n8n community forum: a link, the date and the opening of
each post (the excerpt). `template.csv` is the blinded labelling template made from it.

- The full post text is fetched locally with `pnpm eval:fetch-holdout` into `local/`. It is never
  committed, because it belongs to the forum authors. `local/` is git-ignored.
- `hashes.json` holds a SHA-256 of each fetched file, when it was fetched and its length. It holds no post
  text. It lets anyone check that the text did not change after the labels were locked: fetch the posts
  again and compare the hashes.
- Posts may be edited or deleted later. If a hash no longer matches, the post changed (or the
  conversion did), and the labels were made on the earlier text.

- The excerpts in `cases.json`, `template.csv` and the label files are short quotes or paraphrases of public n8n community forum posts. Where an excerpt is a paraphrase, the file says so. They are kept for research and testing, each with a link to the original post. The posts belong to their authors. If an author wants an excerpt removed, open an issue and it will be removed.
