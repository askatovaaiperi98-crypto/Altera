import { useState, type FormEvent } from "react";
import { ArrowLeft, Check, Upload } from "lucide-react";
import { Link, useLocation } from "wouter";
import { makeId, useStore, type BookStatus } from "@/lib/store";
import { localDate } from "@/lib/activity";

type BookForm = {
  title: string;
  author: string;
  pages: string;
  currentPage: string;
  genre: string;
  startDate: string;
  status: BookStatus;
  rating: string;
  description: string;
  coverDataUrl: string;
};

const emptyForm: BookForm = {
  title: "",
  author: "",
  pages: "",
  currentPage: "0",
  genre: "",
  startDate: "",
  status: "wantToRead",
  rating: "0",
  description: "",
  coverDataUrl: "",
};

const statuses: Array<[BookStatus, string]> = [
  ["currentlyReading", "Читаю сейчас"],
  ["wantToRead", "Хочу прочитать"],
  ["read", "Прочитано"],
  ["onHold", "Отложено"],
];

function compressCover(file: File) {
  return new Promise<string>((resolve, reject) => {
    const imageUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 700 / image.width);
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(imageUrl);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      reject(new Error("Не удалось открыть это изображение"));
    };
    image.src = imageUrl;
  });
}

export default function AddBookForm() {
  const store = useStore();
  const [, navigate] = useLocation();
  const [form, setForm] = useState<BookForm>(emptyForm);
  const [uploading, setUploading] = useState(false);

  function update<K extends keyof BookForm>(key: K, value: BookForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleCover(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      store.setToast("Загрузите файл изображения");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      store.setToast("Выберите изображение меньше 8 МБ");
      return;
    }
    setUploading(true);
    try {
      update("coverDataUrl", await compressCover(file));
      store.setToast("Обложка добавлена");
    } catch {
      store.setToast("Не удалось загрузить обложку");
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pageCount = Number(form.pages);
    const currentPage = Number(form.currentPage);
    if (!form.title.trim() || !form.author.trim() || !Number.isInteger(pageCount) || pageCount < 1) {
      store.setToast("Заполните название, автора и число страниц");
      return;
    }
    if (!Number.isInteger(currentPage) || currentPage < 0 || currentPage > pageCount) {
      store.setToast("Текущая страница должна быть от 0 до общего числа страниц");
      return;
    }

    const today = localDate();
    const book = {
      id: makeId(),
      title: form.title.trim(),
      author: form.author.trim(),
      pages: pageCount,
      currentPage,
      genre: form.genre.trim(),
      startDate: form.startDate,
      finishDate: form.status === "read" ? today : "",
      status: form.status,
      rating: Number(form.rating),
      description: form.description.trim(),
      notes: "",
      quotes: [],
      coverDataUrl: form.coverDataUrl,
      customShelves: [],
      history: currentPage > 0 ? [{ date: today, page: currentPage }] : [],
    };

    store.setBooks((books) => [book, ...books]);
    store.setToast("Книга добавлена в библиотеку");
    navigate(`/books/${book.id}`);
  }

  return (
    <div className="reveal">
      <Link href="/library" className="subtitle form-back-link">
        <ArrowLeft size={15} /> Библиотека
      </Link>
      <div className="page-head">
        <div>
          <div className="eyebrow">НОВАЯ ИСТОРИЯ</div>
          <h1>Добавить книгу</h1>
          <p className="subtitle">Заполните детали, чтобы сохранить книгу в своей библиотеке.</p>
        </div>
      </div>
      <section className="card add-book-card">
        <form onSubmit={submit} className="form-grid">
          <div className="field">
            <label htmlFor="book-title">Название</label>
            <input id="book-title" className="input" required maxLength={120} value={form.title} onChange={(event) => update("title", event.target.value)} placeholder="Например, «Солярис»" />
          </div>
          <div className="field">
            <label htmlFor="book-author">Автор</label>
            <input id="book-author" className="input" required maxLength={100} value={form.author} onChange={(event) => update("author", event.target.value)} placeholder="Имя автора" />
          </div>
          <div className="field">
            <label htmlFor="book-pages">Всего страниц</label>
            <input id="book-pages" className="input" type="number" min="1" step="1" required value={form.pages} onChange={(event) => update("pages", event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="book-current-page">Текущая страница</label>
            <input id="book-current-page" className="input" type="number" min="0" step="1" value={form.currentPage} onChange={(event) => update("currentPage", event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="book-genre">Жанр</label>
            <input id="book-genre" className="input" value={form.genre} onChange={(event) => update("genre", event.target.value)} placeholder="Роман, эссе…" />
          </div>
          <div className="field">
            <label htmlFor="book-status">Статус</label>
            <select id="book-status" className="select" value={form.status} onChange={(event) => update("status", event.target.value as BookStatus)}>
              {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="book-start-date">Дата начала чтения</label>
            <input id="book-start-date" className="input" type="date" value={form.startDate} onChange={(event) => update("startDate", event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="book-rating">Оценка</label>
            <select id="book-rating" className="select" value={form.rating} onChange={(event) => update("rating", event.target.value)}>
              <option value="0">Пока без оценки</option>
              {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} из 5</option>)}
            </select>
          </div>
          <div className="field span-2">
            <label htmlFor="book-description">Описание или заметка</label>
            <textarea id="book-description" className="textarea" maxLength={1200} value={form.description} onChange={(event) => update("description", event.target.value)} placeholder="Чем книга вас заинтересовала?" />
          </div>
          <div className="field span-2">
            <span className="field-label">Обложка</span>
            <label className="btn cover-upload-button">
              <Upload size={15} /> {uploading ? "Загружаем…" : form.coverDataUrl ? "Заменить обложку" : "Загрузить изображение"}
              <input type="file" accept="image/*" hidden disabled={uploading} onChange={(event) => handleCover(event.target.files?.[0])} />
            </label>
            <p className="subtitle cover-storage-note">{store.isAccount ? "Обложка будет сжата и сохранена в вашем аккаунте." : "Обложка будет сжата и сохранена только в этом браузере."}</p>
            {form.coverDataUrl && <img className="cover-preview" src={form.coverDataUrl} alt="Предпросмотр обложки книги" />}
          </div>
          <div className="span-2 add-book-actions">
            <button className="btn btn-primary" type="submit" disabled={uploading}>Сохранить книгу <Check size={15} /></button>
            <Link href="/library" className="btn">Отмена</Link>
          </div>
        </form>
      </section>
    </div>
  );
}