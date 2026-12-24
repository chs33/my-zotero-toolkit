import { assert } from "chai";
import { CardParser } from "../src/modules/cardParser";

describe("card content start marker", function () {
  const parser = new CardParser();

  it("excludes annotation context above the marker", function () {
    const content = parser.applyMarkdownFormatting(
      "Context\n- Scratch answer\n---\nQuestion\n- Answer",
    );
    assert.deepEqual(parser.extractQuestionAnswer(content), {
      question: "Question",
      answer: "Answer",
    });
  });

  it("recognizes a note marker after a list", function () {
    const content = parser.stripHTML(
      "<ul><li><p>Scratch</p></li></ul><p>---</p><p>Question</p><ul><li><p>Answer</p></li></ul>",
    );
    assert.deepEqual(parser.extractQuestionAnswer(content), {
      question: "Question",
      answer: "Answer",
    });
  });

  it("recognizes the horizontal rule rendered by the note editor", function () {
    for (const rule of ["<hr>", "<hr />", '<hr class="divider">']) {
      const content = parser.stripHTML(
        `<div data-schema-version="9"><p>Context</p><ul><li><p>Scratch</p></li></ul>${rule}<p>Question</p><ul><li><p>Answer</p></li></ul></div>`,
      );
      assert.deepEqual(parser.extractQuestionAnswer(content), {
        question: "Question",
        answer: "Answer",
      });
    }
  });

  it("keeps escaped horizontal-rule HTML inside note code blocks", function () {
    const content = parser.stripHTML(
      "<p>Question</p><pre>&lt;hr&gt;</pre><ul><li>Answer</li></ul>",
    );
    assert.deepEqual(parser.extractQuestionAnswer(content), {
      question: "Question\n\n<pre><code><hr></code></pre>",
      answer: "Answer",
    });
  });

  it("keeps literal hyphens inside note code blocks", function () {
    const content = parser.stripHTML(
      "<p>Question</p><pre>before\n---\nafter</pre><ul><li>Answer</li></ul>",
    );
    assert.deepEqual(parser.extractQuestionAnswer(content), {
      question: "Question\n\n<pre><code>before\n---\nafter</code></pre>",
      answer: "Answer",
    });
  });

  it("accepts whitespace and longer markers", function () {
    assert.deepEqual(
      parser.extractQuestionAnswer("Context\n  ----  \nQuestion\n- Answer"),
      { question: "Question", answer: "Answer" },
    );
  });

  it("keeps ordinary text and bullets when no marker is present", function () {
    assert.deepEqual(
      parser.extractQuestionAnswer("Question --- inline\n===\n--\n- Answer"),
      { question: "Question --- inline\n===\n--", answer: "Answer" },
    );
  });

  it("uses the first marker and preserves later content", function () {
    assert.deepEqual(
      parser.extractQuestionAnswer("Context\n---\nQuestion\n---\n- Answer"),
      { question: "Question\n---", answer: "Answer" },
    );
  });

  it("ignores markers inside code blocks", function () {
    for (const code of ["```\n---\n```", "<pre><code>---</code></pre>"]) {
      const result = parser.extractQuestionAnswer(
        `Question\n${code}\n- Answer`,
      );
      assert.equal(result.question, `Question\n${code}`);
      assert.equal(result.answer, "Answer");
    }
  });

  it("returns no card content when the marker is last", function () {
    assert.deepEqual(parser.extractQuestionAnswer("Context\n---"), {
      question: "",
      answer: "",
    });
  });
});
