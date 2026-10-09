import { assert } from "chai";
import { buildItemSelectURL } from "../src/modules/itemLinkCopier";

describe("item select URLs", function () {
  it("builds a user-library item URL", function () {
    assert.equal(
      buildItemSelectURL("ABCD1234", "user", 1),
      "zotero://select/library/items/ABCD1234",
    );
  });

  it("builds a group-library item URL", function () {
    assert.equal(
      buildItemSelectURL("WXYZ9876", "group", 12345),
      "zotero://select/groups/12345/items/WXYZ9876",
    );
  });
});
