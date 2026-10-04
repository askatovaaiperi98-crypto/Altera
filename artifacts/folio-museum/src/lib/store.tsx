import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type BookStatus = "currentlyReading" | "wantToRead" | "read" | "onHold";
export type Book = { id:string; title:string; author:string; pages:number; currentPage:number; genre:string; startDate:string; finishDate:string; status:BookStatus; rating:number; description:string; notes:string; quotes:string[]; coverDataUrl:string; customShelves:string[]; history:{date:string;page:number}[] };
export type Session = {id:string;date:string;durationSeconds:number;bookId:string;pagesRead:number};
export type DiaryEntry = {id:string;date:string;bookId:string;pages:number;timeMinutes:number;mood:string;note:string;rating:number};
type Store = {books:Book[];sessions:Session[];diary:DiaryEntry[];goal:number;completedLessons:string[];quizResults:{date:string;score:number}[];artActivityDates:string[];shelves:string[];toast:string;setToast:(v:string)=>void;setBooks:(v:Book[]|((x:Book[])=>Book[]))=>void;setSessions:(v:Session[]|((x:Session[])=>Session[]))=>void;setDiary:(v:DiaryEntry[]|((x:DiaryEntry[])=>DiaryEntry[]))=>void;setGoal:(v:number)=>void;setLessons:(v:string[]|((x:string[])=>string[]))=>void;setQuizResults:(v:{date:string;score:number}[])=>void;setArtActivityDates:(v:string[]|((x:string[])=>string[]))=>void;setShelves:(v:string[]|((x:string[])=>string[]))=>void;reset:()=>void};
const today=new Date().toISOString().slice(0,10);
const seedBooks:Book[]=[
 {id:"b1",title:"Маленький принц",author:"Антуан де Сент-Экзюпери",pages:96,currentPage:64,genre:"Проза",startDate:today,finishDate:"",status:"currentlyReading",rating:0,description:"История о встрече, которая помогает увидеть главное.",notes:"",quotes:["Зорко одно лишь сердце. Самого главного глазами не увидишь."],coverDataUrl:"",customShelves:["Вечернее чтение"],history:[{date:today,page:64}]},
 {id:"b2",title:"Норвежский лес",author:"Харуки Мураками",pages:384,currentPage:0,genre:"Роман",startDate:"",finishDate:"",status:"wantToRead",rating:0,description:"",notes:"",quotes:[],coverDataUrl:"",customShelves:[],history:[]},
 {id:"b3",title:"Письма к молодому поэту",author:"Райнер Мария Рильке",pages:128,currentPage:128,genre:"Эссе",startDate:"2025-02-10",finishDate:"2025-03-02",status:"read",rating:5,description:"",notes:"Тихая книга, к которой хочется возвращаться.",quotes:["Будьте терпеливы ко всему нерешённому в вашем сердце."],coverDataUrl:"",customShelves:["Любимое"],history:[]},
 {id:"b4",title:"Сад на краю света",author:"Клэр Кигэн",pages:176,currentPage:0,genre:"Современная проза",startDate:"",finishDate:"",status:"onHold",rating:0,description:"",notes:"",quotes:[],coverDataUrl:"",customShelves:[],history:[]}
];
const initial=()=>({books:seedBooks,sessions:[{id:"s1",date:today,durationSeconds:1560,bookId:"b1",pagesRead:12}],diary:[{id:"d1",date:today,bookId:"b1",pages:12,timeMinutes:26,mood:"Спокойно",note:"Несколько страниц перед сном — и день стал тише.",rating:0}],goal:24,completedLessons:["intro"],quizResults:[],artActivityDates:[today],shelves:["Вечернее чтение","Любимое"]});
const C=createContext<Store|null>(null);
export function StoreProvider({children}:{children:ReactNode}){
 const [data,setData]=useState<any>(()=>{try{const v=localStorage.getItem("list-leaf-v1");return v?JSON.parse(v):initial()}catch{return initial()}});
 const [toast,setToast]=useState("");
 useEffect(()=>{try{localStorage.setItem("list-leaf-v1",JSON.stringify(data))}catch{setToast("Хранилище заполнено: попробуйте удалить обложку")}},[data]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(""),2600);return()=>clearTimeout(t)},[toast]);
 const value=useMemo<Store>(()=>({...data,toast,setToast,setBooks:(v:any)=>setData((d:any)=>({...d,books:typeof v==="function"?v(d.books):v})),setSessions:(v:any)=>setData((d:any)=>({...d,sessions:typeof v==="function"?v(d.sessions):v})),setDiary:(v:any)=>setData((d:any)=>({...d,diary:typeof v==="function"?v(d.diary):v})),setGoal:(v:number)=>setData((d:any)=>({...d,goal:v})),setLessons:(v:any)=>setData((d:any)=>{const completed=typeof v==="function"?v(d.completedLessons):v;return {...d,completedLessons:completed,artActivityDates:[...new Set([...(d.artActivityDates??[]),today])]}}),setQuizResults:(v:any)=>setData((d:any)=>({...d,quizResults:v,artActivityDates:[...new Set([...(d.artActivityDates??[]),today])]})),setArtActivityDates:(v:any)=>setData((d:any)=>({...d,artActivityDates:typeof v==="function"?v(d.artActivityDates??[]):v})),setShelves:(v:any)=>setData((d:any)=>({...d,shelves:typeof v==="function"?v(d.shelves):v})),reset:()=>{setData(initial());setToast("Демо-данные восстановлены")}}),[data,toast]);
 return <C.Provider value={value}>{children}{toast&&<div className="toast" role="status">{toast}</div>}</C.Provider>
}
export function useStore(){const v=useContext(C);if(!v)throw new Error("StoreProvider missing");return v}
export const makeId=()=>`${Date.now().toString(36)}${Math.random().toString(36).slice(2,7)}`;
export const formatDate=(date:string)=>new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"});