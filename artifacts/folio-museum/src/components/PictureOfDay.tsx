import { ArrowRight, Palette } from "lucide-react";
import { Link } from "wouter";

export default function PictureOfDay() {
  return (
    <section className="card picture-of-day-card soft-lav">
      <div className="picture-of-day-art">
        <svg viewBox="0 0 720 390" role="img" aria-labelledby="picture-title picture-description">
          <title id="picture-title">Окно в перспективу</title>
          <desc id="picture-description">Авторская учебная иллюстрация с арками, уходящими к точке схода.</desc>
          <defs>
            <linearGradient id="museum-sky" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#e5d9f4" />
              <stop offset="1" stopColor="#f1e4cd" />
            </linearGradient>
            <linearGradient id="museum-floor" x1="0" x2="1">
              <stop offset="0" stopColor="#c2a987" />
              <stop offset="1" stopColor="#ead7b5" />
            </linearGradient>
          </defs>
          <rect width="720" height="390" rx="22" fill="url(#museum-sky)" />
          <circle cx="360" cy="129" r="54" fill="#fff5d8" opacity=".85" />
          <path d="M0 272L360 166l360 106v118H0z" fill="url(#museum-floor)" />
          <path d="M0 272L360 166l360 106M0 331l360-128 360 128M0 380l360-142 360 142" fill="none" stroke="#a98f70" strokeWidth="3" opacity=".62" />
          <path d="M71 286V118a108 108 0 0 1 216 0v109M433 227V118a108 108 0 0 1 216 0v168" fill="none" stroke="#8d759f" strokeWidth="29" opacity=".8" />
          <path d="M110 275V123a68 68 0 0 1 136 0v111M474 222V123a68 68 0 0 1 136 0v128" fill="none" stroke="#efe6f3" strokeWidth="13" />
          <path d="M325 390V267a35 35 0 0 1 70 0v123" fill="#735d86" opacity=".8" />
          <path d="M360 201v189M280 220l80 170M440 220l-80 170" stroke="#fff8ea" strokeWidth="2" opacity=".5" />
        </svg>
      </div>
      <div className="picture-of-day-copy">
        <div className="eyebrow">КАРТИНА ДНЯ · АВТОРСКАЯ ИЛЛЮСТРАЦИЯ</div>
        <h2>Окно в перспективу</h2>
        <p className="picture-credit">Учебная иллюстрация «Лист» · 2026</p>
        <span className="pill lav"><Palette size={13} /> Ренессанс · линейная перспектива</span>
        <p className="picture-fact">Параллельные линии, уходящие к точке схода, помогают художнику создать ощущение глубины.</p>
        <Link href="/courses/renaissance" className="btn btn-lav">Узнать больше <ArrowRight size={14} /></Link>
      </div>
    </section>
  );
}