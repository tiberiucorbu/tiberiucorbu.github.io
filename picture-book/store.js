/** IndexedDB storage for picture books (images live inside the book, so a book is one record). */
const DB = 'picture-book';
const LAST = 'picture-book:last';

function open() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('books', {keyPath: 'id'});
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

const run = (mode, fn) => open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction('books', mode);
    const req = fn(t.objectStore('books'));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
}));

export const saveBook = (book) => { book.updated = new Date().toISOString(); localStorage.setItem(LAST, book.id); return run('readwrite', (s) => s.put(book)); };
export const getBook = (id) => run('readonly', (s) => s.get(id));
export const deleteBook = (id) => run('readwrite', (s) => s.delete(id));
export const lastBookId = () => localStorage.getItem(LAST);

/** Light listing (no need to hold every image in memory for a menu). */
export async function listBooks() {
    const all = await run('readonly', (s) => s.getAll());
    return all.map((b) => ({id: b.id, title: b.title, updated: b.updated, pages: b.pages.length})).sort((a, b) => b.updated.localeCompare(a.updated));
}
