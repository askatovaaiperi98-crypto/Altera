import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, BookmarkPlus, Layers3, Plus, Trash2 } from "lucide-react";
import { Link } from "wouter";
import { useStore, type Book } from "@/lib/store";

export default function ShelfManager() {
  const store = useStore();
  const [name, setName] = useState("");
  const [activeShelf, setActiveShelf] = useState<string | null>(
    store.shelves[0] ?? null,
  );

  useEffect(() => {
    if (activeShelf && !store.shelves.includes(activeShelf)) {
      setActiveShelf(store.shelves[0] ?? null);
    }
  }, [activeShelf, store.shelves]);

  const shelfBooks = activeShelf
    ? store.books.filter((book) => book.customShelves.includes(activeShelf))
    : [];
  const availableBooks = activeShelf
    ? store.books.filter((book) => !book.customShelves.includes(activeShelf))
    : [];

  function createShelf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    if (store.shelves.some((shelf) => shelf.toLocaleLowerCase() === cleanName.toLocaleLowerCase())) {
      store.setToast("Такая полка уже есть");
      return;
    }
    store.setShelves((shelves) => [...shelves, cleanName]);
    setActiveShelf(cleanName);
    setName("");
    store.setToast("Новая полка создана");
  }

  function deleteShelf(shelf: string) {
    if (!confirm(`Удалить полку «${shelf}»? Книги останутся в библиотеке.`)) return;
    store.setShelves((shelves) => shelves.filter((item) => item !== shelf));
    store.setBooks((books) =>
      books.map((book) => ({
        ...book,
        customShelves: book.customShelves.filter((item) => item !== shelf),
      })),
    );
    setActiveShelf(null);
    store.setToast("Полка удалена");
  }

  function toggleBook(book: Book) {
    if (!activeShelf) return;
    const assigned = book.customShelves.includes(activeShelf);
    store.setBooks((books) =>
      books.map((item) =>
        item.id === book.id
          ? {
              ...item,
              customShelves: assigned
                ? item.customShelves.filter((shelf) => shelf !== activeShelf)
                : [...item.customShelves, activeShelf],
            }
          : item,
      ),
    );
    store.setToast(assigned ? "Книга убрана с полки" : "Книга добавлена на полку");
  }

  return (
    <section className="card shelf-manager">
      <div className="shelf-manager-heading">
        <div>
          <div className="eyebrow">СВОЯ КОЛЛЕКЦИЯ</div>
          <h2>Мои полки</h2>
          <p className="subtitle">Собирайте книги по настроению, жанру или планам.</p>
        </div>
        <div className="brand-leaf"><Layers3 size={18} /></div>
      </div>

      <form className="shelf-create-form" onSubmit={createShelf}>
        <label className="sr-only" htmlFor="new-shelf-name">Название новой полки</label>
        <input
          id="new-shelf-name"
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Например, «На лето»"
          maxLength={40}
        />
        <button className="btn btn-primary" type="submit" disabled={!name.trim()}>
          <Plus size={15} /> Создать полку
        </button>
      </form>

      {store.shelves.length > 0 ? (
        <>
          <div className="shelf-tabs" aria-label="Пользовательские полки">
            {store.shelves.map((shelf) => {
              const count = store.books.filter((book) => book.customShelves.includes(shelf)).length;
              return (
                <button
                  key={shelf}
                  className={`shelf-tab ${activeShelf === shelf ? "is-active" : ""}`}
                  onClick={() => setActiveShelf(shelf)}
                  aria-pressed={activeShelf === shelf}
                >
                  {shelf}<span>{count}</span>
                </button>
              );
            })}
          </div>

          {activeShelf && (
            <div className="shelf-content">
              <div className="shelf-title-row">
                <h3>{activeShelf}</h3>
                <button className="btn btn-quiet btn-danger" onClick={() => deleteShelf(activeShelf)}>
                  <Trash2 size={14} /> Удалить полку
                </button>
              </div>
              <div className="shelf-books-grid">
                <div className="shelf-book-column">
                  <div className="eyebrow">НА ЭТОЙ ПОЛКЕ · {shelfBooks.length}</div>
                  {shelfBooks.length ? shelfBooks.map((book) => (
                    <div className="shelf-book-row" key={book.id}>
                      <div className="shelf-book-copy">
                        <Link href={`/books/${book.id}`}>{book.title}<ArrowRight size={13} /></Link>
                        <span className="subtitle">{book.author}</span>
                      </div>
                      <button className="btn btn-quiet" onClick={() => toggleBook(book)} aria-label={`Убрать «${book.title}» с полки`}>
                        Убрать
                      </button>
                    </div>
                  )) : (
                    <p className="subtitle shelf-empty">Пока пусто — добавьте книгу из списка справа.</p>
                  )}
                </div>
                <div className="shelf-book-column">
                  <div className="eyebrow">ДОБАВИТЬ КНИГУ · {availableBooks.length}</div>
                  {availableBooks.length ? availableBooks.map((book) => (
                    <div className="shelf-book-row" key={book.id}>
                      <div className="shelf-book-copy">
                        <Link href={`/books/${book.id}`}>{book.title}<ArrowRight size={13} /></Link>
                        <span className="subtitle">{book.author}</span>
                      </div>
                      <button className="btn btn-quiet" onClick={() => toggleBook(book)} aria-label={`Добавить «${book.title}» на полку`}>
                        <BookmarkPlus size={14} /> Добавить
                      </button>
                    </div>
                  )) : (
                    <p className="subtitle shelf-empty">Все книги уже на этой полке.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="shelf-empty-state">
          <Layers3 size={19} />
          <p>Создайте первую собственную полку, чтобы собрать книги в тематические подборки.</p>
        </div>
      )}
    </section>
  );
}