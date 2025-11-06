// src/modules/cardParser.ts

import { CardData } from "./types";

export class CardParser {
    /**
     * Extract question and answer from content (no --- separators)
     */
    extractQuestionAnswer(content: string): {
        question: string;
        answer: string;
    } {
        const lines = content.split("\n");
        const questionLines: string[] = [];
        const answerLines: string[] = [];
        let inAnswer = false;

        for (const line of lines) {
            const trimmed = line.trim();

            // Check if this is an answer line (starts with -)
            if (trimmed.match(/^-\s+/)) {
                inAnswer = true;
                // Remove the leading "- " and add to answer
                answerLines.push(trimmed.substring(2));
            } else if (inAnswer && trimmed) {
                // Continuation of previous answer item
                if (answerLines.length > 0) {
                    answerLines[answerLines.length - 1] += " " + trimmed;
                }
            } else if (!inAnswer && trimmed) {
                // Question line
                questionLines.push(trimmed);
            }
        }

        return {
            question: questionLines.join("\n").trim(),
            // Use <br> tags to separate answer items in HTML
            answer: answerLines.join("<br>").trim(),
        };
    }
    /**
     * Strip HTML tags from content
     */
    stripHTML(html: string): string {
        let text = html
            .replace(/>\s+</g, "><")
            .replace(/<li[^>]*>\s*/gi, "\n- ")
            .replace(/\s*<\/li>/gi, "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>/gi, "\n")
            .replace(/<p[^>]*>/gi, "\n")
            .replace(/<hr[^>]*>/gi, "\n")
            .replace(/<[^>]+>/g, "")
            .replace(/&nbsp;/g, " ")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");

        text = text
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line)
            .join("\n")
            .trim();

        return text;
    }
}