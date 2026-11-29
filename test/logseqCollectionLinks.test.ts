import { assert } from "chai";
import { buildMarkdownLink } from "../src/modules/markdownLink";
import {
  buildLogseqPageURL,
  extractCollectionURLs,
  normalizeCollectionURL,
  pagesForCollections,
  parseLogseqCollectionLinks,
} from "../src/modules/logseqCollectionLinks";

const url = "zotero://select/library/collections/93XKKYU6";
const other = "zotero://select/library/collections/99AYQYC8";
const page = {
  title: "research dag",
  uuid: "6ae5805a-c323-4deb-b88d-32913b8c4c08",
};

describe("Logseq collection URL matching", function () {
  it("keeps matching when the Markdown collection label changes", function () {
    assert.deepEqual(extractCollectionURLs(`[Old name](${url})`), [url]);
    assert.deepEqual(extractCollectionURLs(`[Renamed collection](${url})`), [
      url,
    ]);
  });

  it("ignores matching names with different URL destinations", function () {
    const links = [
      { page, url: extractCollectionURLs(`[research dag](${other})`)[0] },
    ];
    assert.isEmpty(pagesForCollections(links, [url]));
  });

  it("never matches a URL appearing only in the Markdown label", function () {
    assert.deepEqual(extractCollectionURLs(`[${url}](${other})`), [other]);
    assert.isEmpty(extractCollectionURLs(`[${url}](https://example.com)`));
    assert.isEmpty(extractCollectionURLs(`Text mentioning ${url}`));
    assert.deepEqual(
      extractCollectionURLs(
        buildMarkdownLink(`Misleading [name](${url})`, other),
      ),
      [other],
    );
  });

  it("supports plain URLs, trailing slashes and escaped Markdown labels", function () {
    assert.equal(normalizeCollectionURL(` ${url}/ `), url);
    assert.deepEqual(extractCollectionURLs(url), [url]);
    assert.deepEqual(extractCollectionURLs(`[Name \\[Active\\]](<${url}>)`), [
      url,
    ]);
  });

  it("distinguishes library scopes and whole collection keys", function () {
    const group = "zotero://select/groups/12345/collections/93XKKYU6";
    assert.isEmpty(pagesForCollections([{ page, url: group }], [url]));
    assert.isEmpty(
      pagesForCollections(
        [{ page, url: group }],
        [group.replace("12345", "54321")],
      ),
    );
    assert.isNull(normalizeCollectionURL(`${url}EXTRA`));
    assert.isNull(normalizeCollectionURL(url.replace("collections", "items")));
  });

  it("handles multiple values and deduplicates pages across collections", function () {
    const output = JSON.stringify({
      status: "ok",
      data: {
        result: [
          [
            { "block/title": page.title, "block/uuid": page.uuid },
            `[First](${url}) [Second](${other})`,
          ],
          [{ "block/title": page.title, "block/uuid": page.uuid }, url],
        ],
      },
    });
    assert.deepEqual(
      pagesForCollections(parseLogseqCollectionLinks(output), [url, other]),
      [page],
    );
  });

  it("reports query failures instead of treating them as an empty graph", function () {
    assert.throws(
      () =>
        parseLogseqCollectionLinks(
          '{"status":"error","error":{"message":"Graph missing"}}',
        ),
      "Graph missing",
    );
    assert.throws(() => parseLogseqCollectionLinks("not JSON"));
  });

  it("opens pages by UUID with an encoded graph name", function () {
    assert.equal(
      buildLogseqPageURL("Notes & Projects", page.uuid),
      `logseq://graph/Notes%20%26%20Projects?block-id=${page.uuid}`,
    );
  });
});
