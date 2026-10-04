import { useEffect, useState } from "react";
import { CalendarDays, Star } from "lucide-react";
import { useParams } from "wouter";
import { useStore, type BookStatus } from "@/lib/store";

const statusLabels: Record<BookStatus, string> = {
  currentlyReading: "Читаю сейчас",
  wantToRead: "Хочу прочитать",
  read: "Прочитано",
  onHold: "Отложено",
};

export default function BookMetadataPanel() {
  const { id } = useParams<{ id: string }>();
  const store = useStore();
  const book = store.books.find((item) => item.id === id);
  const [startDate, setStartDate] = useState(book?.startDate ?? "");
  const [finishDate, setFinishDate] = useState(book?.finishDate ?? "");
  const [rating, setRating] = useState(book?.rating ?? 0);
  const [status, setStatus] = useState<BookStatus>(book?.status ?? "wantToRead");

  useEffect(() => {
    setStartDate(book?.startDate ?? "");
    setFinishDate(book?.finishDate ?? "");
    setRating(book?.rating ?? 0);
    setStatus(book?.status ?? "wantToRead");
  }, [book?.id, book?.startDate, book?.finishDate, book?.rating, book?.status]);

  if (!book) return null;
  const bookId = book.id;

  function saveDetails() {
    store.setBooks((books) =>
      books.map((item) =>
        item.id === bookId
          ? { ...item, startDate, finishDate, rating, status }
          : item,
      ),
    );
    store.setToast("Детали книги сохранены");
  }

  return (
    <section className="card book-meta-panel">
      <div className="book-meta-heading">
        <div>
          <div className="eyebrow">ДЕТАЛИ КНИГИ</div>
          <h2>Ваши отметки</h2>
        </div>
        <CalendarDays size={20} color="#85847e" />
      </div>
      <div className="book-meta-fields">
        <div className="field">
          <label htmlFor="detail-book-status">Статус</label>
          <select id="detail-book-status" className="select" value={status} onChange={(event) => setStatus(event.target.value as BookStatus)}>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="detail-book-rating">Оценка</label>
          <div className="book-rating-field">
            <Star size={16} color="#bc9450" />
            <select id="detail-book-rating" className="select" value={rating} onChange={(event) => setRating(Number(event.target.value))}>
              <option value={0}>Без оценки</option>
              {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} из 5</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="detail-book-start">Дата начала</label>
          <input id="detail-book-start" className="input" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="detail-book-finish">Дата завершения</label>
          <input id="detail-book-finish" className="input" type="date" value={finishDate} onChange={(event) => setFinishDate(event.target.value)} />
        </div>
      </div>
      <button className="btn btn-primary" onClick={saveDetails}>Сохранить детали</button>
    </section>
  );
}