/**
 * How much a calendar can hold. The forms enforce these as you type; files and
 * share links, which anyone can craft, are cut to them when read. Without a
 * limit, one enormous title is repeated in the label of every square it
 * covers, and a link a few hundred characters long becomes a gigabyte of page.
 */
export const MAX_NAME_LENGTH = 100;
export const MAX_TITLE_LENGTH = 200;
export const MAX_QUOTE_LENGTH = 1000;
export const MAX_EVENTS = 1000;
