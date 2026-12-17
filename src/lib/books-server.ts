import { createHash } from 'node:crypto';
import { fetchAllFromDirectus, getAssetURL } from './directus';
import { parseTags } from './catalog';
import { BOOK_ORDERS, type BookOrder, type LibraryBook } from './books';
import { bookEditions, type EditionLink } from './book-editions';
import { formatFrenchText } from './french-typography';

type BookRow = {
  id: string; archived: boolean; sort: number | null; title: string; slug: string | null; short_description: string | null;
  cover_image: { id: string; modified_on: string | null; filesize: number | string | null } | null;
  tags: unknown; date_created: string | null;
  author: { id: string; name: string; slug: string; status: string; type: unknown } | null;
  ebook_files: EditionLink[];
  ebook_download_files: EditionLink[];
};
const BOOK_FIELDS = [
  'id', 'archived', 'sort', 'title', 'slug', 'short_description', 'tags', 'date_created',
  'cover_image.id', 'cover_image.modified_on', 'cover_image.filesize',
  'author.id', 'author.name', 'author.type', 'author.slug', 'author.status',
  ...['ebook_files', 'ebook_download_files'].flatMap(relation => [
    `${relation}.*`,
    ...['id', 'title', 'filename_download', 'type', 'filesize', 'modified_on', 'metadata'].map(field => `${relation}.directus_files_id.${field}`),
  ]),
].join(',');

function assetRevision(file: { id: string; modified_on: unknown; filesize: unknown }) {
  return createHash('sha256').update(`${file.id}:${file.modified_on}:${file.filesize}`).digest('hex').slice(0, 12);
}

function bookSlug(book: BookRow, used: Set<string>) {
  const slug = book.slug;
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(`${book.title} : renseignez un slug composé de minuscules, de chiffres et de tirets dans Directus.`);
  }
  if (used.has(slug)) throw new Error(`${book.title} : le slug « ${slug} » est déjà utilisé par la bibliothèque.`);
  used.add(slug);
  return slug;
}

export async function fetchBooks(order: BookOrder = 'selection'): Promise<LibraryBook[]> {
  const rows = await fetchAllFromDirectus<BookRow>(`books?filter[archived][_eq]=false&fields=${BOOK_FIELDS}&sort=sort,title,id`, 100, { required: true });
  const used = new Set<string>([...BOOK_ORDERS, 'page']);
  const books: LibraryBook[] = rows.filter(row => !row.archived && row.id && row.title).map(row => ({
    id: String(row.id),
    slug: bookSlug(row, used),
    title: formatFrenchText(row.title), description: formatFrenchText(row.short_description || ''),
    cover: row.cover_image
      ? `${getAssetURL(row.cover_image.id, 'thumbnail')}&v=${assetRevision(row.cover_image)}` : null,
    author: row.author?.status === 'published' && row.author.slug
      ? { id: String(row.author.id), name: row.author.name, slug: row.author.slug } : null,
    tags: [...new Set(parseTags(row.tags))], created: row.date_created || '',
    // EPUB contents are immutable: a new edition receives a new Directus UUID.
    editions: bookEditions(row.ebook_files, row.ebook_download_files, file => getAssetURL(file.id)!, row.title),
  }));
  if (order === 'nouveautes') books.sort((a, b) => b.created.localeCompare(a.created));
  return books;
}
