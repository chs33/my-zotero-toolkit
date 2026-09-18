import { assert } from "chai";
import { buildCollectionSelectURL } from "../src/modules/collectionLinkCopier";

describe("collection select URLs", function () {
  it("builds a user-library collection URL", function () {
    assert.equal(
      buildCollectionSelectURL("ABCD1234", "user", 1),
      "zotero://select/library/collections/ABCD1234",
    );
  });

  it("builds a group-library collection URL", function () {
    assert.equal(
      buildCollectionSelectURL("WXYZ9876", "group", 12345),
      "zotero://select/groups/12345/collections/WXYZ9876",
    );
  });
});
