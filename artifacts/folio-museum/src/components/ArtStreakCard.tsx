import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import {
  activeDays,
  daysLabel,
  localDate,
  monthGrid,
  shiftDate,
  summarizeStreak,
} from "@/lib/activity";
import { useStore } from "@/lib/store";
import "@/components/streak.css";

const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const milestones = [3, 7, 14, 30, 60, 100, 180, 365];

/** Today's local date; moves on by itself when midnight passes in an open tab. */
function useToday(): string {
  const [today, setToday] = useState(() => localDate());
  useEffect(() => {
    const check = () => setToday(localDate());
    const timer = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}

function StreakFlame({ lit }: { lit: boolean }) {
  return (
    <svg className={`streak-flame ${lit ? "is-lit" : ""}`} viewBox="0 0 96 112" aria-hidden="true">
      <path className="streak-flame-outer" d="M50 4c4 20 34 32 34 64 0 23-16 40-36 40S12 91 12 69c0-15 8-24 14-33 3 7 6 11 11 14C35 33 38 16 50 4Z" />
      <path className="streak-flame-leaf" d="M49 50c13 11 20 20 20 32 0 13-9 21-21 21s-21-8-21-20c0-13 11-20 22-33Z" />
      <path className="streak-flame-vein" d="M48 101V72m0 14 9-8m-9 15-9-8" />
    </svg>
  );
}

export default function ArtStreakCard() {
  const { books, sessions, diary, quizResults, artActivityDates, isAccount } = useStore();
  const today = useToday();
  const days = useMemo(
    () => activeDays({ books, sessions, diary, quizResults, artActivityDates }),
    [books, sessions, diary, quizResults, artActivityDates],
  );
  const streak = useMemo(() => summarizeStreak(days, today), [days, today]);
  /** Months back from the current one. */
  const [offset, setOffset] = useState(0);

  if (!isAccount) return null;

  const [year, month] = today.split("-").map(Number);
  const shown = new Date(year, month - 1 - offset, 1);
  const shownKey = localDate(shown).slice(0, 7);
  const isActive = (date: string) => date <= today && days.has(date);
  const countIn = (prefix: string) =>
    [...days].filter((day) => day.startsWith(prefix) && day <= today).length;
  const firstDay = [...days].sort()[0] ?? today;
  // A year back is always browsable, further if the history is older.
  const [firstYear, firstMonth] = firstDay.split("-").map(Number);
  const monthsBack = Math.max(12, (year - firstYear) * 12 + month - firstMonth);
  const goal = milestones.find((value) => value > streak.current) ?? streak.current + 100;
  const left = goal - streak.current;

  const message = streak.activeToday
    ? "Сегодняшний день уже в серии. Отличная работа!"
    : streak.current > 0
      ? "Позанимайтесь сегодня, чтобы не прервать серию."
      : "Почитайте, пройдите урок или викторину — и серия начнётся.";

  return (
    <section className="card streak-card" aria-labelledby="streak-title" data-testid="card-streak">
      <div className="streak-hero">
        <div className="streak-emblem">
          <StreakFlame lit={streak.activeToday} />
          {streak.activeToday && <span className="streak-check"><Check size={14} strokeWidth={3} /></span>}
        </div>
        <div className="streak-copy">
          <div className="eyebrow">Моя серия</div>
          <h2 id="streak-title" className="streak-number" data-testid="text-streak-current">
            <strong key={streak.current}>{streak.current}</strong>
            <span>{daysLabel(streak.current)} подряд</span>
          </h2>
          <p className="subtitle">{message}</p>
        </div>
        <div className="streak-goal">
          <div className="streak-goal-row">
            <span>Цель: {goal} {daysLabel(goal)}</span>
            <span>ещё {left}</span>
          </div>
          <div
            className="streak-goal-track"
            role="progressbar"
            aria-label="До следующей цели серии"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={streak.current}
          >
            <i style={{ width: `${(streak.current / goal) * 100}%` }} />
          </div>
        </div>
        <dl className="streak-stats">
          <div>
            <dt><Trophy size={14} /> Лучшая серия</dt>
            <dd data-testid="text-streak-best">{streak.best} <small>{daysLabel(streak.best)}</small></dd>
          </div>
          <div>
            <dt><CalendarDays size={14} /> В этом месяце</dt>
            <dd data-testid="text-streak-month">{countIn(today.slice(0, 7))} <small>{daysLabel(countIn(today.slice(0, 7)))}</small></dd>
          </div>
        </dl>
      </div>

      <div className="streak-calendar">
        <div className="streak-calendar-head">
          <button type="button" onClick={() => setOffset(offset + 1)} disabled={offset >= monthsBack} aria-label="Предыдущий месяц">
            <ChevronLeft size={17} />
          </button>
          <div aria-live="polite">
            <b>{shown.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}</b>
            <span>{countIn(shownKey)} {daysLabel(countIn(shownKey))} с занятиями</span>
          </div>
          <button type="button" onClick={() => setOffset(offset - 1)} disabled={offset === 0} aria-label="Следующий месяц">
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="streak-weekdays" aria-hidden="true">
          {weekdays.map((name) => <span key={name}>{name}</span>)}
        </div>
        <ol className="streak-days" key={shownKey}>
          {monthGrid(shown.getFullYear(), shown.getMonth()).map((cell, index) => {
            if (!cell) return <li key={`empty-${index}`} aria-hidden="true" />;
            const active = isActive(cell.date);
            const classes = [
              active && "is-active",
              active && isActive(shiftDate(cell.date, -1)) && "joins-left",
              active && isActive(shiftDate(cell.date, 1)) && "joins-right",
              cell.date === today && "is-today",
              cell.date > today && "is-future",
            ].filter(Boolean).join(" ");
            return (
              <li
                key={cell.date}
                className={classes}
                data-date={cell.date}
                aria-current={cell.date === today ? "date" : undefined}
                title={active ? "Вы занимались в этот день" : undefined}
              >
                <span>{cell.day}</span>
                {active && <span className="sr-only">, были занятия</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
