import { Palette } from "lucide-react";
import { useStore } from "@/lib/store";

function localDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function ArtStreakCard() {
  const store = useStore();
  const activeDates = new Set(store.artActivityDates ?? []);
  const cursor = new Date();
  let count = 0;

  while (activeDates.has(localDate(cursor))) {
    count += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const dayLabel = count === 1 ? "день" : count > 1 && count < 5 ? "дня" : "дней";

  return (
    <section className="card soft-lav art-streak-card">
      <div className="brand-leaf art-streak-icon"><Palette size={18} /></div>
      <div>
        <div className="eyebrow">ИЗУЧЕНИЕ ИСКУССТВА</div>
        <div className="art-streak-count">{count === 0 ? "Начните серию сегодня" : `${count} ${dayLabel} подряд`}</div>
        <p className="subtitle">{count === 0 ? "Первый завершённый урок или мини-викторина отметит сегодняшний день." : "Учитываем дни, когда вы завершали урок или проходили мини-викторину."}</p>
      </div>
    </section>
  );
}