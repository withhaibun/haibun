/** JSON as the content of a script element: each `<` as its escape, which JSON reads back as `<`. No text it states then ends the element or
 *  opens a comment that would change where the element ends (HTML, "Restrictions for contents of script elements"). */
export const scriptJson = (json: string): string => json.replaceAll("<", "\\u003c");
