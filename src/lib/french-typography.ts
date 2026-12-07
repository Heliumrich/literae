const nbsp = '\u00a0';
const punctuationSpaces = /(?<!\s)[ \t\u2009]+(?=[?!:;»])|(?<=«)[ \t\u2009]+/gu;
const encodedQuoteSpaces = /(?<=&laquo;|&#0*171;|&#x0*ab;)[ \t\u2009]+|(?<!\s)[ \t\u2009]+(?=&raquo;|&#0*187;|&#x0*bb;)/giu;
const htmlMarkup = /<!--[\s\S]*?-->|<(pre|code|script|style|textarea|kbd|samp)\b(?:"[^"]*"|'[^']*'|[^'"<>])*>[\s\S]*?<\/\1\s*>|<\/?[a-z](?:"[^"]*"|'[^']*'|[^'"<>])*>/gi;

export function formatFrenchText(text: string): string {
  return text.replace(punctuationSpaces, nbsp);
}

export function formatFrenchHtml(html: string): string {
  const formatTextNode = (text: string) => formatFrenchText(text).replace(encodedQuoteSpaces, nbsp);
  let result = '';
  let end = 0;
  // Apply typography after Markdown rendering, to visible text outside tags and code.
  for (const match of html.matchAll(htmlMarkup)) {
    result += formatTextNode(html.slice(end, match.index)) + match[0];
    end = match.index + match[0].length;
  }
  return result + formatTextNode(html.slice(end));
}
