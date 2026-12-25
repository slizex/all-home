/* ================= All-Home · Haus-Design (ab 1.39.0) =================
   Zweite Oberfläche neben der bisherigen, verwandt mit dem Haus-Design von AllTrack 8.0.0: das Haus als Bühne im
   Papierschnitt, sechs Zimmer für sechs Lebensbereiche, der Briefkasten für alles, was zu tun ist.
   Wird nur geladen, wenn die Person es unter Mehr › Darstellung einschaltet (user_settings.smart.haus). Gerechnet und
   gespeichert wird ausschließlich in index.html; hierher kommt alles über die Brücke A (hxBruecke in index.html).
   Aufbau: 1 Himmel und Zeit · 2 Szene · 3 Bühne und Kamera · 4 Daten je Zimmer · 5 Seiten · 6 Zeichnen und Bedienung
   Gebaut mit werkzeug/haus/bau-haus.js – dort ändern, nicht hier. */
window.AllHomeHaus=function(A){
"use strict";
var ic=A.ic,sym=A.sym,esc=A.esc,t=A.t,tf=A.tf,tn=A.tn,eur=A.eur,eur0=A.eur0;
function $(s){return document.querySelector(s);}
function kl(n,a,b){return Math.max(a,Math.min(b,n));}
function ruhig(){try{return matchMedia("(prefers-reduced-motion: reduce)").matches;}catch(e){return false;}}
function flach(){return window.innerWidth>=640&&window.innerHeight<=480;}
function breit(){return window.innerWidth>=900||flach();}
function merk(k,v){try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);}catch(e){return null;}}
/* Kleine Überraschungen: je Gerät abschaltbar unter Mehr › Darstellung */
function extras(){return merk("ah_haus_extras")!=="0";}

/* ================= 1. Himmel und Zeit ================= */
/* Auf- und Untergang der Sonne aus dem Datum (Mitte Deutschlands, auf wenige Minuten genau) – ohne Standort und ohne Netz */
var BREITE=50.6,LAENGE=8.4;
function sonne(d){
  var rad=Math.PI/180,tag=Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(d.getFullYear(),0,0))/864e5);
  var g=2*Math.PI/365*(tag-1),gl=229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
  var dk=0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
  var h=Math.acos(Math.cos(90.833*rad)/(Math.cos(BREITE*rad)*Math.cos(dk))-Math.tan(BREITE*rad)*Math.tan(dk))/rad;
  var zone=-d.getTimezoneOffset(),mitte=720-4*LAENGE-gl+zone;
  return {auf:mitte-4*h,unter:mitte+4*h};
}
function stimmung(d){
  d=d||new Date();var s=sonne(d),m=d.getHours()*60+d.getMinutes();
  if(m>=s.auf-40&&m<s.auf+90)return "morgen";
  if(m>=s.auf+90&&m<s.unter-75)return "tag";
  if(m>=s.unter-75&&m<s.unter+35)return "abend";
  return "nacht";
}
function jahreszeit(monat){return monat<=2||monat===12?"winter":monat<=5?"fruehling":monat<=8?"sommer":"herbst";}
function monatHeute(){return Number(A.todayISO().slice(5,7));}
function himmel(){return HX.stimmungFest||stimmung();}

/* ================= 2. Szene ================= */
/* Die Welt ist 400 × 440 Einheiten groß, der Boden liegt bei 376. Feste Teile sind ein SVG; alles, was sich bewegt, liegt als
   eigenes Element darüber – sonst müsste das Handy das ganze Haus bei jedem Bild neu zeichnen. */
var BODEN=376;
var PLAN={wx:58,ww:284,sicht:412,tuer:200,dach:"M34 171q-6 0-2.5-5l160-93q8.5-5 17 0l160 93q3.5 5-2.5 5Z",
  raeume:{arbeit:{x:67,y:178,w:84,h:91},wohn:{x:158,y:178,w:84,h:91},bad:{x:249,y:178,w:84,h:91},garage:{x:67,y:277,w:84,h:91},flur:{x:158,y:277,w:84,h:99},technik:{x:249,y:277,w:84,h:91}}};
function r(x,y,w,h,f,rx,mehr){return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'"'+(rx?' rx="'+rx+'"':"")+' fill="'+f+'"'+(mehr||"")+'/>';}
function p(d,f,mehr){return '<path d="'+d+'" fill="'+f+'"'+(mehr||"")+'/>';}
function k(x,y,rad,f,mehr){return '<circle cx="'+x+'" cy="'+y+'" r="'+rad+'" fill="'+f+'"'+(mehr||"")+'/>';}
function el(x,y,rx,ry,f,mehr){return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+f+'"'+(mehr||"")+'/>';}
function strich(d,f,w,mehr){return '<path d="'+d+'" fill="none" stroke="'+f+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"'+(mehr||"")+'/>';}
function lage(d,f,tief,mehr){return p(d,"#2b1830",' opacity=".16" transform="translate(0 '+(tief||2.4)+')"')+p(d,f,mehr);}
function lr(x,y,w,h,f,rx,tief){return r(x,y,w,h,"#2b1830",rx,' opacity=".16" transform="translate(0 '+(tief||1.6)+')"')+r(x,y,w,h,f,rx);}
function schatten(x,y,rx,ry){return el(x,y,rx,ry||3,"#2b1830",' opacity=".2"');}
function text(x,y,s,gr,f,mehr){return '<text x="'+x+'" y="'+y+'" font-size="'+gr+'" font-weight="800" text-anchor="middle" fill="'+(f||"#2b1830")+'"'+(mehr||"")+'>'+s+'</text>';}
function verschoben(dx,inhalt){return dx?'<g transform="translate('+dx+' 0)">'+inhalt+'</g>':inhalt;}
function fenster(x,y,w,h,extra){
  var id=("fx"+x+"_"+y+"_"+w).replace(/\./g,"-"),form='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+Math.max(2.4,w*.06)+'"/>',f=function(fill,mehr){return form.replace("/>",' fill="'+fill+'"'+(mehr||"")+'/>');},st=Math.max(4,w*.07);
  return f("#2b1830",' opacity=".14" transform="translate(0 1.4)" stroke="#2b1830" stroke-width="'+st+'"')+f("#fffaf2",' stroke="#fffaf2" stroke-width="'+st+'"')+
    '<clipPath id="'+id+'">'+form+'</clipPath><g clip-path="url(#'+id+')">'+r(x,y,w,h,"var(--hx-fh)")+
    p("M"+x+" "+(y+h*.72)+"q"+w*.3+" "+(-h*.22)+" "+w*.55+" "+(-h*.02)+"t"+w*.5+" "+(-h*.04)+"V"+(y+h)+"H"+x+"Z","var(--hx-fw)")+
    (extra||k(x+w*.68,y+h*.56,h*.19,"var(--hx-fl)")+r(x+w*.68-.9,y+h*.62,1.8,h*.3,"#6b4630"))+
    '<g class="hx-fschnee" fill="#fff">'+[[.2,.2],[.45,.35],[.8,.18],[.3,.55],[.6,.08],[.9,.45]].map(function(q){return '<circle cx="'+(x+w*q[0])+'" cy="'+(y+h*q[1])+'" r="'+Math.max(1,w*.016)+'"/>';}).join("")+'</g></g>'+
    strich("M"+(x+w/2)+" "+y+"v"+h+"M"+x+" "+(y+h/2)+"h"+w,"#fffaf2",Math.max(1.7,w*.03));
}
function ordner(x,y,b,h,f){return r(x,y,b,h,f,.8)+r(x,y,b*.2,h,"#fff",.6,' opacity=".18"')+r(x+b*.2,y+h*.14,b*.6,h*.34,"#fffaf2",.4)+k(x+b/2,y+h*.76,b*.2,"#2b1830",' opacity=".34"');}
var WAND={arbeit:"#d3e2c6",wohn:"#ffc65c",bad:"#cbe9f6",garage:"#d5dbe3",flur:"#f4e3cd",technik:"#f6d9c4"};
var MOEBEL={
  arbeit:function(B){
    var F=["#c4532d","#2f8077","#ffb23e","#7a3b53","#1a7fae","#46a873","#e98a5b","#2f5cbb"],reg="",i;
    function brett(x,y,n){var o="";for(i=0;i<4;i++)o+=ordner(x+1.1+i*5.3,y-14,4.9,14,F[(i+n)%8]);return o+lage("M"+x+" "+y+"h23v2.4h-23Z","#a5642c",1.2);}
    reg=brett(5,29,0)+brett(5,49,4)+brett(56,29,3)+brett(56,49,6);
    return r(0,0,B,79,"#d3e2c6")+r(0,54,B,25,"#bdd1ae")+r(0,53,B,1.6,"#fffaf2")+r(0,79,B,12,"#8c6b4f")+r(0,79,B,1.8,"#b08f70")+verschoben((B-84)/2,
      fenster(33,14,18,22)+reg+schatten(42,85.5,36)+
      /* Schreibtisch: links Schubladen, rechts Tresor */
      lage("M14 62h17v21h-17Z","#8f5526",1.2)+r(15.5,64,14,7.6,"#a5642c",.8)+r(15.5,73.2,14,7.6,"#a5642c",.8)+k(22.5,67.8,1.1,"#e3c07a")+k(22.5,77,1.1,"#e3c07a")+
      lage("M53 62h17v21h-17Z","#56606e",1.2)+r(54.6,64,13.8,17,"#6d7887",1.2)+k(61.5,72.5,4.2,"#3c4552")+k(61.5,72.5,2.6,"#c3cedb")+strich("M61.5 72.5l1.5-1.5","#3c4552",.9)+
      lr(10,58.6,64,3.8,"#b87333",1,1.6)+
      /* Lampe, Papiere, Sparschwein */
      strich("M18 58.4h8M22 58.4V50l5-4.6","#3b2740",1.5)+lage("M23.4 46.4l5-6 6 5-3.4 3.8Z","#2f8077",1)+
      r(36,56,12,2.4,"#fffaf2",.4)+r(37,54.2,10,1.9,"#ffd27a",.4)+
      el(62.5,53,6.2,4.6,"#f39aa8")+r(58.2,56,2.2,2.8,"#dc7f90",.6)+r(64.4,56,2.2,2.8,"#dc7f90",.6)+el(57,52.8,1.7,2,"#dc7f90")+p("M58.4 49.6l.2-2.6 2.4 1.6Z","#dc7f90")+k(59.6,51.6,.6,"#2b1830")+strich("M61.4 49.4h3","#a4495c",1)+k(62.9,46.6,1.7,"#ffc53d")+
      /* Stuhl davor */
      strich("M42 72v8M35 85l7-5 7 5","#4a3850",1.8)+lage("M33.5 63q0-3.4 3.4-3.4h10.2q3.4 0 3.4 3.4v9.4h-17Z","#c4532d",1.4)+r(35.5,62,13,1.4,"#fff",.6,' opacity=".22"'));
  },
  wohn:function(B){
    var tap="",n=Math.round(B/11);for(var i=0;i<n;i++)tap+=r((B/n*(i+.25)).toFixed(2),0,B/n/2,79,"#fff",0,' opacity=".13"');
    return r(0,0,B,79,"#ffc65c")+tap+r(0,79,B,12,"#b87333")+r(0,79,B,2,"#d39355")+strich("M"+B/4+" 82v9M"+B/2+" 82v9M"+B*.75+" 82v9","#8f5622",.8,' opacity=".6"')+verschoben((B-84)/2,
      /* Bord mit Ball, Pokal und Büchern: Mitgliedschaften */
      lage("M27 19.5h30v2.4h-30Z","#fffaf2",1.2)+k(32,15.7,3.7,"#fffaf2")+p("M32 13.9l1.7 1.2-.6 2h-2.2l-.6-2Z","#2b1830")+p("M39 8.5h6v3.5q0 3-3 3t-3-3Z","#e0a52e")+strich("M39 9.8q-2 .2-1.6 1.8t2 1.5M45 9.8q2 .2 1.6 1.8t-2 1.500","#e0a52e",.8)+r(41.3,15,1.4,2.7,"#c98a2b")+r(39.6,17.4,4.8,2.1,"#7a3b53",.4)+r(48.5,12.3,2.4,7.2,"#c4532d",.4)+r(51.2,13.3,2.4,6.2,"#2f8077",.4)+r(53.9,11.8,2,7.7,"#7a3b53",.4)+
      /* Fernseher */
      lr(20.5,27,43,25.5,"#2b1830",2,1.8)+
      schatten(42,86,38)+
      /* Topfpflanze links, Stehlampe rechts */
      strich("M9 76V58M9 76q-1-7-5-11M9 76q1-7 5-11","#2f7d53",1.9)+k(4,64,2.7,"#46a873")+k(14,64,2.7,"#46a873")+k(9,56,3.2,"#58bd86")+k(5.6,70.5,1.9,"#58bd86")+k(12.4,70.5,1.9,"#58bd86")+p("M4.5 76h9l-1.4 9.5H5.9Z","#c4532d")+r(3.6,74.3,10.8,2.9,"#d9693f",.8)+
      strich("M75 85V57M70.5 85.5h9","#3b2740",1.5)+
      /* Lowboard mit Router und Telefon */
      lr(19,65,46,14,"#a5642c",1.4,1.8)+r(20.6,66.8,20.4,10.4,"#b87333",.8)+r(43,66.8,20.4,10.4,"#b87333",.8)+k(38.6,72,1,"#ffd27a")+k(45.4,72,1,"#ffd27a")+r(22,79,3,6,"#6b3f1c",.8)+r(59,79,3,6,"#6b3f1c",.8)+
      strich("M25 61.5l-1.5-5.5M34 61.5l1.5-5.500","#3b2740",1)+r(23,61.3,13,3.7,"#fffaf2",1.2)+r(38.5,62.4,7,2.6,"#2b1830",.8)+r(52,55.5,5.2,9.5,"#35263c",1)+r(52.8,56.6,3.6,7,"#8fd0ea",.4));
  },
  wohnLampe:function(){return lage("M69.5 58l2.8-9.5h5.4l2.8 9.5Z","#fffaf2",1.2);},
  tvBild:function(){return r(22,28.5,40,22.5,"#2c5c8f",1)+k(52,35,4.2,"#ffd27a")+p("M22 45q9-9 18-3t22-4v13H22Z","#2f8077")+p("M22 49q12-6 22-2t18-2v6H22Z","#46a873")+p("M38.5 35.5q0-1 .9-.5l6.2 3.6q.8.5 0 1l-6.2 3.6q-.9.5-.9-.5Z","#fffaf2",' opacity=".9"');},
  bad:function(B){
    var g="",i,n=Math.round(B/12);for(i=1;i<n;i++)g+="M"+(B/n*i).toFixed(2)+" 0v79";for(i=1;i<7;i++)g+="M0 "+(i*11.3).toFixed(1)+"h"+B;
    return r(0,0,B,79,"#cbe9f6")+strich(g,"#fff",.8,' opacity=".75"')+r(0,45.2,B,3,"#8fcbe6")+r(0,79,B,12,"#6fa9c6")+r(0,79,B,1.8,"#93c4db")+verschoben((B-84)/2,
      /* Hausapotheke */
      lr(27,11,30,28,"#fffdf8",2.4,2)+strich("M42 12.5v25","#c9d6dd",1)+k(39.7,33.5,.9,"#8fa3b3")+k(44.3,33.5,.9,"#8fa3b3")+k(42,22.5,7.2,"#2f9e6b")+r(40.2,17.7,3.6,9.6,"#fff",.6)+r(37.2,20.7,9.6,3.6,"#fff",.6)+
      /* Handtuch links, Bord rechts */
      strich("M4 17h17","#c79a5e",1.8)+lage("M6.5 17h12v18q-3 2-6 0t-6 0Z","#ff9d7a",1.3)+r(6.5,28.5,12,2.2,"#fffaf2")+
      lage("M63.5 33h17v2.4h-17Z","#fffaf2",1.2)+r(65,24.5,4,8.5,"#e98a5b",1.2)+r(65.7,22.9,2.6,2,"#fffaf2",.5)+r(70.4,26.7,3.7,6.3,"#46a873",1)+r(75.5,23.5,3.6,9.5,"#7a3b53",1)+
      /* Waschbecken */
      schatten(42,85,34)+strich("M42 53v-6q0-3.2 3.2-3.2t3.2 2.700","#7f8fa3",2.7)+strich("M42 53v-6q0-3.2 3.2-3.2t3.2 2.700","#c3cedb",1.1)+
      p("M38.5 66h7l1.7 19h-10.4Z","#e4eef4")+lage("M23 54h38q.5 13.5-13 14h-12q-13.5-.5-13-14Z","#fffdf8",1.8)+r(21,52,42,3.6,"#fffdf8",1.8)+r(22.5,55.4,39,.9,"#2b1830",0,' opacity=".13"')+
      /* Wäschekorb links, Erste-Hilfe-Tasche rechts */
      p("M5 66h14l-1.5 19h-11Z","#d9a86b")+strich("M6 71h12M6.3 76h11.4M6.7 81h10.600","#b27d40",1)+r(4,64,16,3,"#c98d56",1)+
      strich("M68 71q0-4 4-4t4 4","#1d6b49",1.5)+lr(64,71,16,14,"#2f9e6b",2,1.2)+r(70.7,74,2.6,8,"#fff",.4)+r(68,76.7,8,2.6,"#fff",.4));
  },
  garage:function(B,o){
    var l="",i;for(i=1;i<8;i++)l+="M0 "+i*9.9+"h"+B;
    return r(0,0,B,79,"#d5dbe3")+strich(l,"#b4bdc9",.8)+r(0,79,B,12,"#8d95a1")+r(0,79,B,1.8,"#a9b1bc")+r(0,0,B,7.5,"#9aa5b3")+strich("M0 2.6h"+B+"M0 5.1h"+B,"#7f8b9b",.7)+verschoben((B-84)/2,
      strich("M34 7.5v3M50 7.5v3","#5e6876",1)+r(30,10.5,24,2.8,"#fffaf2",1.2)+
      /* Reifen links und rechts, Werkzeug in der Mitte */
      k(12.5,27,7.6,"#2b1830",' opacity=".16" transform="translate(0 1.4)"')+k(12.5,27,7.6,"#3a2f42")+k(12.5,27,4,"#c3cbd6")+k(12.5,27,1.2,"#3a2f42")+
      k(71.5,27,7.6,"#2b1830",' opacity=".16" transform="translate(0 1.4)"')+k(71.5,27,7.6,"#3a2f42")+k(71.5,27,4,"#c3cbd6")+k(71.5,27,1.2,"#3a2f42")+
      lr(27,17.5,30,13,"#c79a5e",1,1.2)+strich("M32 20v7.500","#5e6876",1.6)+k(32,20.5,1.9,"#5e6876")+r(37.5,20,5,2.6,"#7a3b53",.4)+strich("M40 22v6","#a5642c",1.5)+strich("M47 20v4.500","#c4532d",2)+strich("M47 24v4","#5e6876",1)+strich("M52.5 20.5v7","#2f8077",1.8)+
      /* Auto von vorn */
      schatten(42,84.5,35,3.2)+r(17.5,75,9.5,9,"#2b2130",2)+r(57,75,9.5,9,"#2b2130",2)+
      p("M22 55l5.8-14.5Q29 37.5 32.2 37.5h19.6q3.2 0 4.4 3L62 55Z","#23719c")+p("M27 54l4.5-11.3q.8-2 2.9-2h15.2q2.1 0 2.9 2L57 54Z","#d3ecf6")+p("M33 53.5l5.5-12h3.8l-5.6 12Z","#fff",' opacity=".55"')+
      el(18.8,53.5,3.3,2.4,"#23719c")+el(65.2,53.5,3.3,2.4,"#23719c")+
      lage("M13.5 61q0-7 7-7h43q7 0 7 7v12q0 4-4 4h-49q-4 0-4-4Z","#2c86b8",1.6)+r(20,55.6,44,1.5,"#fff",.7,' opacity=".28"')+
      r(31.5,60.5,21,4.6,"#1b4f70",2.3)+strich("M34 62.8h16","#5ba6cd",.7)+
      r(12.5,69.5,59,5.6,"#dfe5ec",2.8)+r(12.5,73.3,59,1.8,"#aeb8c5",.9)+
      r(29.5,68.3,25,6.6,"#2b1830",1.2)+r(30,68.8,24,5.6,"#fff",.8)+r(30,68.8,2.7,5.6,"#1d4fb8",.6)+text(43.5,73.5,o.kz,o.gr,"#15131e",""));
  },
  scheinwerfer:function(){return el(21,62.3,4.8,4,"#fff6d0")+el(21,62.3,4.8,4,"none",' stroke="#c3cedb" stroke-width="1"')+el(63,62.3,4.8,4,"#fff6d0")+el(63,62.3,4.8,4,"none",' stroke="#c3cedb" stroke-width="1"');},
  flur:function(B){
    var pan="";for(var x=9.2;x<B;x+=9.2)if(x<20||x>B-20)pan+="M"+x.toFixed(1)+" 66v33";
    return r(0,0,B,64,"#f4e3cd")+r(0,64,B,35,"#e3c5a1")+r(0,62.5,B,2.5,"#fffaf2")+strich(pan,"#d2b089",1)+verschoben((B-84)/2,
      /* Garderobe links */
      strich("M3 24h16","#a5642c",2.2)+k(7,26,1.3,"#a5642c")+k(15.5,26,1.3,"#a5642c")+lage("M4 27q3-2 6 0l2 8-1 17H3l-1-17Z","#1a7fae",1.2)+strich("M7 30v21","#14648a",.8)+strich("M15.5 27q-2 8 0 14t-.5 12","#c4532d",3)+
      p("M4.5 86.5h4.2v6.3q2.9.2 2.9 2.8V97H4.5ZM12.5 86.5h4.2v6.3q2.9.2 2.9 2.8V97h-7.1Z","#5b3d33")+
      /* Pinnwand rechts: Ausweis und Zettel */
      lr(64.5,22,16.5,25,"#c79a5e",1,1.2)+r(66,23.5,13.5,22,"#dcb583",.6)+r(67.2,25.5,11,7,"#dfeefa",.8)+r(68.4,27,2.9,3.9,"#6b86a5",.4)+strich("M72.8 28h4M72.8 30h3","#6b86a5",.8)+r(67.5,35,5.2,6,"#ffe08a",.3)+r(73.9,36.5,4,6.5,"#f3a9a0",.3)+k(72.7,25.5,.9,"#c4532d")+k(70,35.2,.8,"#2f5cbb")+k(75.9,36.7,.8,"#2f8077")+
      /* Schirmständer */
      strich("M71 85V72q0-3-2.5-3","#2f8077",1.6)+strich("M75.2 85V69.500","#ffb23e",1.6)+p("M67.7 84h10.5l-1 13h-8.5Z","#7a3b53")+r(67.2,83.5,11.5,2,"#96506b",.8)+
      strich("M42 0v9","#3b2740",1.1)+lage("M36.5 14q0-5 5.5-5t5.5 5Z","#fffaf2",1.1)+
      verschoben(-5.5,p("M27.5 99V46q0-18 20-18t20 18v53Z","#2b1830",' opacity=".16" transform="translate(0 2)"')+p("M27.5 99V46q0-18 20-18t20 18v53Z","#fffaf2")+p("M30.5 99V47q0-16 17-16t17 16v52Z","#a5642c")+
        p("M34.5 55V48q0-12.5 13-12.5T60.5 48v7Z","#ffe3a8",' class="hx-tuerfenster"')+strich("M47.5 36v19","#8a4f1f",1.6)+r(34.5,60,11,33,"#955622",1)+r(49.5,60,11,33,"#955622",1)+r(42,66,11,3.2,"#e3c07a",1.2)+r(44,67.2,7,.9,"#5b3512")+k(60.9,66,1.7,"#ffd27a")));
  },
  technik:function(B){
    return r(0,0,B,79,"#f6d9c4")+r(0,46,B,33,"#ecc6aa")+r(0,45,B,1.6,"#fffaf2")+r(0,79,B,12,"#a89684")+r(0,79,B,1.8,"#c4b3a1")+verschoben((B-84)/2,
      /* Heizung links mit Rohren */
      strich("M9 48v31","#c98a2b",1.7)+strich("M13 48v31","#c4532d",1.7)+strich("M17 48v31","#7f8fa3",1.7)+lr(4.5,14,17,35,"#fffdf8",2.2,1.6)+r(7.5,18,11,6,"#35505f",.8)+strich("M9.5 21h4","#9be4c0",1)+p("M13 29.5c3 3 4.3 5 4.3 7.6a4.3 4 0 0 1-8.6 0c0-2.1 1.7-2.9 2.1-5 1.3.8 2.1-.5 2.2-2.6Z","#ff8a3c")+
      /* Zählerschrank rechts */
      lr(62.5,14,17,28,"#e6eaef",1.6,1.6)+[[67,20.5],[75,20.5]].map(function(q){return k(q[0],q[1],3.1,"#fffdf8")+k(q[0],q[1],3.1,"none",' stroke="#8b96a5" stroke-width=".9"')+strich("M"+q[0]+" "+q[1]+"l1.3-1.500","#c4532d",.8);}).join("")+r(65.5,27.5,11,4,"#35263c",.6)+text(71,30.9,"04424",3.3,"#fffaf2")+r(65.5,34.5,11,4,"#35263c",.6)+text(71,37.9,"00251",3.3,"#fffaf2")+
      /* Bord über der Waschmaschine */
      lage("M27 32h30v2.4h-30Z","#fffaf2",1.2)+r(29.5,23,5.5,9,"#1a9fd8",1)+r(30.7,21.2,3,2.2,"#fffaf2",.5)+lage("M38 25h8v7h-8Z","#ffb23e",.6)+r(39.5,27,5,1.6,"#fffaf2",.4)+p("M49 25.5h6.5l-.8 6.5h-4.9Z","#c98d56")+
      schatten(42,85,34)+lr(27,46,30,38,"#fffdf8",2.6,1.8)+r(27,46,30,7.5,"#e6edf2",2.6)+r(27,50,30,3.5,"#e6edf2")+k(32,49.7,1.8,"#8fa3b3")+r(46.5,48.3,7.5,2.9,"#35505f",.6)+k(42,67.5,11.5,"#c3cedb")+k(42,67.5,9.6,"#38617c")+
      /* Mülltonne rechts, Eimer und Besen gegenüber stehen die Rohre */
      p("M64 60h14l-1.3 24H65.3Z","#2f7d53")+strich("M68 64v16M71 64v16M74 64v16","#246242",.9)+r(62.5,56.8,17,3.8,"#46a873",1.2)+k(66,84,1.8,"#2b1830")+k(76,84,1.8,"#2b1830"));
  },
  trommel:function(){return k(0,0,8.6,"#5c9ab8")+p("M-7.5-3q4 6 8 2t7.2 1.5q-1 7-7.7 7.2Q-8 7-7.5-3Z","#ff9d7a")+p("M-3 1.5q4 3.5 9 2-1.5 4.6-6 4.7t-5.5-3Z","#ffd27a")+p("M-5-6q4-2.5 7 0t4 2q-5 3-8 1T-5-6Z","#fff",' opacity=".55"');}
};
function raum(name,q,o){
  var auf=name==="flur",d="M"+(q.x+7)+" "+q.y+"h"+(q.w-14)+"q7 0 7 7v"+(q.h-(auf?7:14))+(auf?"h-"+q.w:"q0 7-7 7h-"+(q.w-14)+"q-7 0-7-7")+"v-"+(q.h-(auf?7:14))+"q0-7 7-7Z",id="hxr_"+name;
  return '<g class="hx-raum"><clipPath id="'+id+'"><path d="'+d+'"/></clipPath><g clip-path="url(#'+id+')">'+p(d,WAND[name])+'<g transform="translate('+q.x+' '+q.y+')">'+MOEBEL[name](q.w,o)+'</g>'+
    '<rect x="'+q.x+'" y="'+q.y+'" width="'+q.w+'" height="'+q.h+'" fill="#0c1030" class="hx-dunkel" style="opacity:calc(var(--hx-nacht)*(1 - var(--l-'+name+')*.92))"/>'+
    '<path d="M-80 -80H480V520H-80Z'+d+'" fill="#2b1830" fill-rule="evenodd" opacity=".5" filter="url(#hxweich)" transform="translate(0 4)"/></g></g>';
}
function laubkrone(){return '<g class="hx-laub">'+lage("M330 288q-17-2-17-20 0-15 14-20 3-20 23-20t23 19q15 5 14 21-1 19-18 20Z","var(--hx-l3)",3)+lage("M336 278q-13-3-12-16 1-12 13-14 3-14 16-14t16 14q11 4 10 15-1 13-13 15Z","var(--hx-l2)",2.4)+lage("M344 262q-8-2-7-10 1-8 9-9 3-8 11-7 8 1 9 9 7 3 5 10-2 7-9 7Z","var(--hx-l1)",2)+'</g>';}
function boden(tuer){
  return p("M-900 390Q-500 366-160 379T120 371 420 377 760 368 1300 384V1200H-900Z","var(--hx-gd)")+p("M-900 390Q-500 366-160 379T120 371 420 377 760 368 1300 384V389Q900 372 560 380T200 376-160 384-900 396Z","#fff",' opacity=".09"')+
    '<g class="hx-schnee">'+p("M-900 390Q-500 366-160 379T120 371 420 377 760 368 1300 384V1200H-900Z","var(--hx-schnee)")+p("M-900 402Q-500 378-160 391T120 384 420 390 760 380 1300 396V1200H-900Z","#8fa3c9",' opacity=".16"')+'</g>'+
    p("M"+(tuer-21)+" 376h42q8 24 34 46t60 84H"+(tuer-65.5)+"q20-60 38-84t18-46Z","var(--hx-weg)");
}
function defs(){return '<defs><filter id="hxweich" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.6"/></filter><filter id="hxweich2" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="6"/></filter></defs>';}
function svgAuf(kl){return '<svg class="'+kl+'" width="400" height="440" viewBox="0 0 400 440" aria-hidden="true" focusable="false">';}
function weltSvg(o){
  var c=PLAN,l=c.wx,b=c.ww,re=l+b,baum=36,
    busch=lage("M312 377q-6-16 9-19 4-12 16-7 12-4 14 8 10 6 4 18Z","var(--hx-busch)",2)+'<g class="hx-schnee">'+p("M322 357q4-11 15-6 12-4 14 8-7-4-14 0-7-5-15-2Z","#fff")+'</g>';
  return svgAuf("hx-welt-svg")+defs()+boden(c.tuer)+
    el(200,378,b/2+20,7,"#120a1c",' opacity=".34" filter="url(#hxweich2)"')+
    '<g transform="translate('+baum+' 0)">'+r(346,280,8,96,"#6b4630",2)+strich("M350 304l-15-17-9-3M335 287l-2-13M350 294l14-18 10-3M364 276l-1-14M349 314l14-9M350 286l-2-24-7-10M348 264l8-12M350 316l-16-7","#6b4630",3.2)+laubkrone()+
    '<g class="hx-schnee">'+strich("M326 282l9 3 13 14M365 274l-13 16M373 271l-7 2M362 304l-11 7M341 250l5 8M334 307l13 5","#fff",2)+'</g></g>'+
    '<g transform="translate('+(re-245.6)+' 75.4) scale(.8)">'+busch+'</g><g transform="translate('+(l+245.6)+' 75.4) scale(-.8 .8)">'+busch+'</g>'+
    /* Dachboden: Archivkisten, Notfallkoffer, Kassenbuch */
    '<g class="hx-boden">'+lage("M"+(l+8)+" 172v-22h"+(b-16)+"v22Z","#7b4a35",0)+r(l+8,150,b-16,3,"#96604a")+(function(){var s="";for(var x=l+38;x<re-20;x+=35)s+="M"+x+" 153v19";return strich(s,"#5f3626",1.2);})()+
      lage("M126 152h30v20h-30Z","#d9a441",1.5)+r(139,152,4,20,"#b9822b")+lage("M129 138h24v14h-24Z","#c98d56",1.2)+r(138,142,6,4,"#fffaf2",.6)+
      strich("M192 146q0-6 8-6t8 6","#8d2a14",2.4)+lage("M182 146h36v26h-36Z","#d8552f",1.8)+r(197.5,151,5,16,"#fffaf2",.8)+r(192,156.5,16,5,"#fffaf2",.8)+
      lage("M244 150h28v22h-28Z","#2f5cbb",1.6)+r(244,150,4.5,22,"#244790")+r(253,155,14,8,"#fffaf2",1)+text(260,161.4,"€",7)+'</g>'+
    p("M"+l+" 172h"+b+"v204h-"+b+"Z","var(--hx-wand)")+p("M"+l+" 172h9v204h-9ZM"+(re-9)+" 172h9v204h-9Z","#2b1830",' opacity=".05"')+r(l,172,b,5,"#2b1830",0,' opacity=".2"')+
    Object.keys(c.raeume).map(function(n){return raum(n,c.raeume[n],o);}).join("")+
    r(l-4,373,b+8,4,"#8d7b74",1.5)+r(c.tuer-23,372,46,5,"#b7a49a",1.5)+r(c.tuer-17,370.5,34,2.6,"#7a5a3a",1)+'</svg>';
}
function ziegel(){
  var s="",y,i;
  for(y=0;y<4;y++){var hb=38+y*33,ny=100+y*19;for(i=-Math.floor(hb/11)-1;i<=Math.floor(hb/11);i++){var x=200+i*11+(y%2?5.5:0);if(Math.abs(x-200)<=hb-5.5)s+="M"+(x-5.5)+" "+ny+"q5.5 7 11 0";}}
  return strich(s,"#8f3517",1.2,' opacity=".34"');
}
function schnee(){
  var hb=170,d=PLAN.dach.replace(/Z$/,""),n=12,s=hb*2/n,i;
  d+="q"+(-s/2).toFixed(2)+" 1.330"+(-s).toFixed(2)+" "+(-5.33);
  var h=[6.33,3.33,9.34,4.33,8.34,13.66,9.66,14.66,8.66,11.66,6.67],e=[-5.33,-5.33,-5.33,-5.33,-5.33,5.33,5.33,5.33,5.33,5.33,5.33];
  for(i=0;i<11;i++)d+="q"+(-s/2).toFixed(2)+" "+h[i]+" "+(-s).toFixed(2)+" "+e[i];
  return d+"Z";
}
function dachSvg(){
  var d=PLAN.dach,li=34,re=400-li,sx=270;
  return svgAuf("hx-dach-svg")+r(sx,84,19,48,"#8a5145")+r(sx,84,5,48,"#a3685a")+r(sx-3,80,25,7,"#6f3d33",1.5)+'<g class="hx-schnee">'+p("M"+(sx-4)+" 81q0-5 6-5h15q6 0 6 5Z","var(--hx-dsch)")+'</g>'+
    p(d,"#7e2f16",' transform="translate(0 4)"')+p(d,"#c4532d")+strich("M"+li+" 168l"+(194-li)+"-91.5q6-4 12 0L"+re+" 168","#dd7549",3.2)+ziegel()+p("M"+(li-2)+" 166h"+(re-li+4)+"q3 5-2 5H"+li+"q-5 0-2-5Z","#9c3d1c")+
    '<g class="hx-schnee">'+p(schnee(),"#2b1830",' opacity=".14" transform="translate(0 2.5)"')+p(schnee(),"var(--hx-dsch)")+'</g>'+
    '<g class="hx-dachfenster">'+k(200,130,15,"#2b1830",' opacity=".16" transform="translate(0 2)"')+k(200,130,15,"#fffaf2")+k(200,130,11.5,"var(--hx-df)")+strich("M200 118.5v23M188.5 130h23","#fffaf2",2)+'</g></svg>';
}
function kette(){
  var f=["#ffd27a","#ff8d80","#7ddcff","#8fe3b0"],o="",li=31.5,n=18,s=(400-2*li)/n,i;
  for(i=0;i<n;i++)o+=k((li+s*(i+.5)).toFixed(1),174.6+(i%2?1:0),2.5,f[i%4],' class="hx-lk'+(i%2)+'"');
  return '<svg class="hx-kette" width="400" height="440" viewBox="0 0 400 440" aria-hidden="true">'+strich("M"+li+" 171"+Array.from({length:n},function(_,j){return "q"+(s/2).toFixed(2)+" "+(j%2?5:3)+" "+s.toFixed(2)+" 0";}).join(""),"#3b2740",.9)+o+'</svg>';
}
function katze(schlaeft){
  return schlaeft?'<svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">'+p("M3 13q-3-9 8-10 12-1 13 8 0 2-2 2Z","#35263c")+p("M4 8L3 3l4 2 4-2 1 5q0 4-4 4T4 8Z","#46354d")+strich("M23 11q3-3-1-6","#35263c",2)+strich("M5.5 8.5h1.5M9 8.5h1.500","#ffcf7a",.8)+'</svg>'
    :'<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">'+p("M7 23q-2-9 3-13 7-1 8 6 1 5-1 7Z","#1b1426")+p("M4 10L3 3l4 2.5L11 3l0 7q0 3-3.5 3T4 10Z","#1b1426")+strich("M17 21q6-1 4-8","#1b1426",2.2)+k(6,8.5,.8,"#ffd27a")+k(9,8.5,.8,"#ffd27a")+'</svg>';
}
function wolke(kl2){return '<svg class="hx-wolke '+kl2+'" viewBox="0 0 120 52" aria-hidden="true"><path d="M20 50Q4 48 6 36t16-12Q26 6 44 8q12 1 17 11 8-8 20-5 12 3 13 14 18 0 20 11 0 11-14 11Z" fill="#2b1830" opacity=".1" transform="translate(0 2.5)"/><path d="M20 48Q4 46 6 34t16-12Q26 4 44 6q12 1 17 11 8-8 20-5 12 3 13 14 18 0 20 11 0 11-14 11Z" fill="var(--hx-wolke)"/></svg>';}
function vordergrund(){
  return '<svg class="hx-vl" viewBox="0 0 160 90" aria-hidden="true">'+p("M0 90V46q14-6 20 10 4-22 18-22-2 14-8 22 12-10 22-4-6 12-16 16 12 0 14 22Z","var(--hx-v2)")+p("M0 90V66q22-8 34 6 12-6 24 0 16 4 22 18Z","var(--hx-v1)")+'<g class="hx-blume">'+k(24,50,4,"#fffaf2")+k(24,50,1.7,"#ffb23e")+k(52,60,3.4,"#ff9d7a")+k(52,60,1.4,"#fffaf2")+'</g></svg>'+
    '<svg class="hx-vr" viewBox="0 0 160 90" aria-hidden="true">'+p("M160 90V38q-16-4-22 14-4-20-20-18 4 12 10 20-14-8-22 0 8 10 18 12-14 2-14 24Z","var(--hx-v2)")+p("M160 90V62q-20-8-32 8-14-8-26 2-14 4-20 18Z","var(--hx-v1)")+'<g class="hx-blume">'+k(132,48,3.8,"#fffaf2")+k(132,48,1.6,"#ffb23e")+k(108,64,3.2,"#c9b3ff")+k(108,64,1.3,"#fffaf2")+'</g></svg>';
}
function kasten(){
  var form="M8 47V25Q8 9 22 9H44Q58 9 58 25V47Z";
  return '<svg width="50" height="72.2" viewBox="0 0 64 92.4" aria-hidden="true"><ellipse cx="32.5" cy="88.5" rx="16" ry="3" fill="#2b1830" opacity=".3"/>'+
    r(28,44,9,45,"#6b4630",1.5)+r(28,44,3,45,"#8f6447",1.5)+
    '<g class="hx-fahne">'+r(50.5,2,3.2,28,"#fffaf2",1.6)+p("M53.7 2.5h15.5l-4.2 5.2 4.2 5.2H53.7Z","#d8442a")+'</g>'+
    '<path d="'+form+'" fill="#2b1830" opacity=".2" transform="translate(0 3)" stroke="#2b1830" stroke-width="4" stroke-linejoin="round"/>'+
    '<path d="'+form+'" fill="#f4ab1d" stroke="#fffaf2" stroke-width="4.500" stroke-linejoin="round" paint-order="stroke"/>'+
    p("M8 47V25Q8 9 21 9T34 25V47Z","#ffcf4d")+p("M8 42.5h50V47H8Z","#8a4a08",' opacity=".22"')+
    r(13,28,16,3.6,"#6b3a0c",1.8)+
    /* Umschlag auf der Seite: daran erkennt man ihn auch klein */
    r(37,23.5,18,13,"#fffaf2",1.6)+strich("M38.3 25.3l7.7 6 7.7-6","#8a4a08",1.8)+
    '<g class="hx-schnee">'+p("M9.5 18Q12 5.5 22 5.5H44Q54 5.5 56.5 18q-4 1.5-8-2.5-5 3.5-10 0-5.5 3.5-10.5 0-5 4-9.5 1-4 2.5-9 1.5Z","var(--hx-dsch)")+'</g></svg>';
}
function huegel(){
  var h1="M-900 280C-820 280 -710 248 -620 248C-530 248 -410 288 -320 288C-230 288 -105 240 -25 240C55 240 140 300 200 300C260 300 345 240 425 240C505 240 630 288 720 288C810 288 930 248 1020 248C1110 248 1220 280 1300 280V1200H-900Z",h2="M-900 350C-820 350 -660 312 -560 312C-460 312 -320 344 -230 344C-140 344 -25 318 35 318C95 318 150 345 200 345C250 345 305 318 365 318C425 318 540 344 630 344C720 344 860 312 960 312C1060 312 1220 350 1300 350V1200H-900Z";
  return '<svg class="hx-h1" width="400" height="440" viewBox="0 0 400 440" aria-hidden="true">'+p(h1,"var(--hx-h1)")+
      '<g fill="var(--hx-h1d)">'+[[27,253],[13,249],[-57,245],[-73,247],[-129,258],[359,253],[373,249],[443,245],[459,247],[515,258]].map(function(q){return '<path d="M'+q[0]+' '+q[1]+'l7-24 7 24Z"/>';}).join("")+'</g></svg>'+
    '<svg class="hx-h2" width="400" height="440" viewBox="0 0 400 440" aria-hidden="true">'+p(h2,"#2b1830",' opacity=".12" transform="translate(0 -3)"')+p(h2,"var(--hx-h2)")+
      '<g class="hx-schnee"><clipPath id="hxh2"><path d="'+h2+'"/></clipPath><path d="'+h2+'" clip-path="url(#hxh2)" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="22"/></g></svg>';
}
function ding(x,y,w,h,klasse,inhalt,mehr){return '<div class="'+klasse+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px'+(mehr?";"+mehr:"")+'">'+(inhalt||"")+'</div>';}
function teil(q,inhalt,kl2){return ding(q.x+(q.w-84)/2,q.y,84,q.h,"hx-teil"+(kl2?" "+kl2:""),'<svg width="84" height="'+q.h+'" viewBox="0 0 84 '+q.h+'" aria-hidden="true">'+inhalt+'</svg>');}
function schein(q,cx,cy,rx,ry,f,name){return ding(q.x,q.y,q.w,q.h,"hx-schein","",'border-radius:7px;background:radial-gradient('+rx+'px '+ry+'px at '+(cx+(q.w-84)/2)+'px '+cy+'px,'+f+');opacity:calc(var(--l-'+name+')*.95)');}
/* bewegliche Teile je Zimmer */
var LEBEN={
  arbeit:function(q){return schein(q,29,49,34,28,"rgba(255,238,170,.9),rgba(255,214,110,.35) 48%,transparent 76%","arbeit");},
  wohn:function(q){return teil(q,MOEBEL.tvBild(),"ah-tv")+schein(q,75,56,40,46,"rgba(255,244,190,.95),rgba(255,226,140,.4) 46%,transparent 76%","wohn")+teil(q,MOEBEL.wohnLampe())+
    teil(q,k(27,63.2,.9,"#46c37f",' class="ah-led"')+k(30,63.2,.9,"#46c37f",' class="ah-led ah-l2"')+k(33,63.2,.9,"#ffb23e",' class="ah-led ah-l3"'));},
  bad:function(q){return schein(q,42,12,46,40,"rgba(255,255,240,.85),rgba(255,255,220,.25) 50%,transparent 78%","bad")+ding(q.x+(q.w-84)/2+47,q.y+47,3,5,"hx-tropfen");},
  garage:function(q){return teil(q,MOEBEL.scheinwerfer())+schein(q,42,12,48,34,"rgba(255,250,220,.75),rgba(255,250,220,.2) 52%,transparent 78%","garage")+
    ding(q.x+(q.w-84)/2+21,q.y+62,0,0,"ah-licht","",'opacity:calc((var(--l-garage) - .62)*2.4)')+ding(q.x+(q.w-84)/2+63,q.y+62,0,0,"ah-licht","",'opacity:calc((var(--l-garage) - .62)*2.4)');},
  flur:function(q){return schein(q,42,15,46,58,"rgba(255,238,180,.85),rgba(255,220,140,.3) 50%,transparent 78%","flur");},
  technik:function(q){return teil(q,'<g transform="translate(42 67.5)"><g class="ah-trommel">'+MOEBEL.trommel()+'</g></g>'+strich("M35.5 62q2.5-3.5 6-4","#fff",1.3,' opacity=".7"'))+schein(q,13,36,26,26,"rgba(255,170,90,.8),rgba(255,150,70,.25) 52%,transparent 78%","technik");}
};
/* Kennzeichen für das Auto in der Garage: das erste hinterlegte, sonst bleibt das Schild leer */
function schild(){
  var c=A.CONTRACTS.filter(function(x){return !A.imArchiv(x)&&raumVonArt(x.art)==="garage"&&(A.fahrzeugVon(x)||{}).kz;})[0];
  if(!c)return {kz:"",gr:4.5};
  var s=A.fahrzeugVon(c).kz.replace(/[-\s]+/g,"\u2009").slice(0,14);
  return {kz:esc(s),gr:Math.min(4.5,34/Math.max(1,s.replace(/\u2009/g,"").length+1.2)).toFixed(2)};
}
function szeneHtml(){
  var w=weltSvg(schild()),R=PLAN.raeume,n=Object.keys(R);
  n.forEach(function(x){w+=LEBEN[x](R[x]);});
  w+=ding(278,310.5,26,14,"hx-katze-tag",katze(true),"transform:scale(.94);transform-origin:50% 100%");
  /* Zimmer, Briefkasten, Dach: echte Links und Knöpfe über der Zeichnung */
  n.forEach(function(x){var q=R[x];w+='<a class="hx-tuer" href="#/vertraege?r='+x+'" data-zi="'+x+'" style="left:'+q.x+'px;top:'+q.y+'px;width:'+q.w+'px;height:'+q.h+'px"><span class="sr"></span></a>'+
    '<span class="ah-zahl" data-zz="'+x+'" aria-hidden="true" style="left:'+(q.x+q.w-17)+'px;top:'+(q.y-6)+'px" hidden></span>';});
  w+='<button class="hx-kasten" type="button" data-h="post" style="left:0;top:309px;width:50px;height:72px">'+kasten()+'<span class="hx-kzahl" hidden></span></button>';
  w+='<div class="hx-rauch" aria-hidden="true"><i></i><i></i><i></i></div>';
  w+='<div class="hx-dach">'+dachSvg()+kette()+'<span class="hx-katze-nacht">'+katze(false)+'</span><button class="hx-dachknopf" type="button" data-h="dach" aria-expanded="false" aria-label="'+esc(t("Dach anheben: Kosten je Bereich, Notfallmappe und Archiv"))+'"></button></div>';
  return '<div class="hx-himmel"></div><div class="hx-sterne"></div><div class="hx-raketen" aria-hidden="true"><i></i><i></i><i></i></div><div class="hx-gestirn"></div>'+wolke("w1")+wolke("w2")+wolke("w3")+
    '<div class="hx-fall hx-fern"></div><div class="hx-ebene hx-land1"></div><div class="hx-ebene hx-land2"></div><div class="hx-fall hx-nah"></div>'+
    '<div class="hx-ebene hx-welt">'+w+'</div><div class="hx-vorn" aria-hidden="true">'+vordergrund()+'</div>';
}

/* ================= 3. Bühne und Kamera ================= */
var HX={an:false,blick:"haus",raum:null,dach:false,papier:null,lade:{},licht:{},hoehe:0,breite:0,erst:true,wurf:null,brief:0};
var bild=null,buehne=null,welt=null;
function svg(w,h,inhalt,kl2){return '<svg width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" aria-hidden="true"'+(kl2?' class="'+kl2+'"':"")+'>'+inhalt+'</svg>';}
function buehneBauen(){
  bild.innerHTML=szeneHtml();
  var h=document.createElement("div");h.innerHTML=huegel();
  bild.querySelector(".hx-land1").appendChild(h.firstChild);bild.querySelector(".hx-land2").appendChild(h.firstChild);
  welt=bild.querySelector(".hx-welt");HX.licht={};
}
/* ---- Kamera ---- */
function hoeheFuer(blick){
  var vh=HX.vh||window.innerHeight,w=HX.vw||window.innerWidth,o=HX.oben||0;
  if(breit())return vh;
  if(blick==="haus")return Math.round(kl(vh*.545,290,Math.max(430,w*.92)))+o;
  if(blick==="zimmer")return Math.round(kl(vh*.36,210,Math.max(330,w*.6)))+o;
  return Math.round(kl(vh*.15,96,140))+o;
}
/* Bildausschnitt → {s: Maßstab, x, y: Verschiebung}. Haus, Zimmer, von fern, Dach offen. */
function ausschnitt(blick,W,H){
  var o=HX.oben||0,pc=breit(),fl=flach(),unten=fl?72:pc?112:40,kopf=o+(fl?20:pc?76:58),s;
  if(blick==="zimmer"){
    var q=PLAN.raeume[HX.raum]||PLAN.raeume.technik;
    s=Math.min(W/(q.w+(pc?34:22)),(H-kopf-unten+4)/(q.h+3));s=Math.min(s,pc?4.6:3.6);
    return {s:s,x:W/2-(q.x+q.w/2)*s,y:kopf+(H-kopf-unten+4)/2-(q.y+q.h/2)*s};
  }
  if(blick==="fern"&&!pc){s=kl((H-o-42)/312,.24,.6);return {s:s,x:W/2-200*s,y:H-34-BODEN*s};}
  /* ganzes Haus samt Briefkasten und Baum */
  s=kl(Math.min(W/PLAN.sicht,(H-kopf-unten)/310),.55,2.3);
  if(HX.dach){s=Math.min(s,W/352);return {s:s,x:W/2-200*s,y:H*(pc?.62:.74)-150*s};}
  return {s:s,x:W/2-200*s,y:H-unten-BODEN*s};
}
function transf(a){return "translate("+a.x.toFixed(2)+"px,"+a.y.toFixed(2)+"px) scale("+a.s.toFixed(4)+")";}
function misch(a,b,f){return {s:a.s+(b.s-a.s)*f,x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f};}
function kameraSetzen(sofort){
  if(!welt)return;
  var W=buehne.clientWidth-(breit()?30:0),H=hoeheFuer(HX.blick),dachMerk=HX.dach;
  HX.hoehe=H;HX.breite=W;
  if(sofort)bild.classList.add("hx-sofort");
  var ziel=ausschnitt(HX.blick,W,H);HX.dach=false;var ruhe=ausschnitt("haus",W,hoeheFuer("haus"));HX.dach=dachMerk;
  /* Fernes bewegt sich weniger als das Haus – daher die Tiefe beim Hineingehen */
  ruhe.y+=HX.blick==="haus"?0:H-hoeheFuer("haus");
  bild.style.height=Math.max(H,breit()?0:hoeheFuer("haus"))+"px";
  welt.style.transform=transf(ziel);
  bild.querySelector(".hx-land2").style.transform=transf(HX.blick==="fern"?misch(ruhe,ziel,.8):misch(ruhe,ziel,.34));
  bild.querySelector(".hx-land1").style.transform=transf(HX.blick==="fern"?misch(ruhe,ziel,.6):misch(ruhe,ziel,.16));
  bild.querySelector(".hx-vorn").style.top=(H-(breit()?0:26))+"px";
  buehne.style.setProperty("--bh",H+"px");
  document.documentElement.style.setProperty("--hx-bh",H+"px");
  /* Dach: gerade so weit nach oben, dass die Zettel darunter Platz haben */
  var zettel=buehne.querySelector(".hx-zettel"),dh=0;
  if(zettel){var kante=ziel.y+150*ziel.s;zettel.style.bottom=(H-kante+4)+"px";dh=(zettel.offsetHeight+14)/ziel.s;}
  welt.querySelector(".hx-dach").style.transform=HX.dach?"translate(0,"+(-dh-19).toFixed(1)+"px)":"none";
  HX.massstab=ziel.s;
  if(sofort){void bild.offsetWidth;requestAnimationFrame(function(){requestAnimationFrame(function(){if(bild)bild.classList.remove("hx-sofort");});});}
}
/* Licht je Zimmer: 0 = fast aus, 0,55 = wie üblich, 1 = hier ist etwas zu tun */
function lichtSetzen(o){
  Object.keys(o).forEach(function(c){HX.licht[c]=o[c];if(bild)bild.style.setProperty("--l-"+c,kl(o[c],0,1.15).toFixed(3));});
}
function stimmungSetzen(){
  if(!bild)return;
  var st=himmel(),jz=HX.jzFest||jahreszeit(monatHeute()),d=document.documentElement,alt=d.getAttribute("data-hxst"),heute=A.todayISO().slice(5);
  d.setAttribute("data-hxst",st);buehne.setAttribute("data-jz",jz);buehne.setAttribute("data-fz",jz);
  buehne.classList.toggle("hx-extras",extras());
  buehne.classList.toggle("hx-advent",extras()&&heute>="12-01"&&heute<="12-31");
  buehne.classList.toggle("hx-silvester",extras()&&(heute==="12-31"||heute==="01-01"));
  /* „Automatisch“ folgt dem Himmel; gemerkt wird dabei nichts (zweiter Wert) */
  if(alt!==st)A.applyTheme(A.themeWahl()==="auto"?st==="nacht":A.themeWahl()==="dark",true);
}
/* Tiefe: Rechner folgt der Maus, Handy dem Scrollen */
var tiefeT=null;
function tiefe(px,py){
  if(!bild||ruhig()||tiefeT)return;
  tiefeT=requestAnimationFrame(function(){tiefeT=null;if(!bild)return;bild.style.setProperty("--px",px.toFixed(3));bild.style.setProperty("--py",py.toFixed(3));});
}

/* ================= 4. Daten je Zimmer ================= */
/* Reihenfolge = Liste auf der Hausseite; g = Gruppen aus index.html, die hier wohnen */
var RAEUME=[
  {k:"technik",l:"Wohnen & Energie",i:"house",g:["wohnen"],hin:"In den Hausanschlussraum"},
  {k:"arbeit",l:"Geld & Versicherungen",i:"shield",g:["geld","vers"],hin:"Ins Arbeitszimmer"},
  {k:"wohn",l:"Medien & Vereine",i:"handy",g:["komm","mitglied"],hin:"Ins Wohnzimmer"},
  {k:"garage",l:"Auto & Mobilität",i:"auto",g:["mobil"],hin:"In die Garage"},
  {k:"bad",l:"Gesundheit",i:"health",g:[],hin:"Ins Bad"},
  {k:"flur",l:"Ausweise & Pflichten",i:"stempel",g:["pflicht"],hin:"In den Flur"}];
/* Arten, die sachlich in ein anderes Zimmer gehören als ihre Gruppe */
var SONDER={kranken:"bad",zahnzusatz:"bad",kfz_vers:"garage"};
/* so liegen die Zimmer im Haus: links nach rechts, oben nach unten */
var FOLGE=["arbeit","wohn","bad","garage","flur","technik"];
function raumInfo(k){return RAEUME.filter(function(x){return x.k===k;})[0]||null;}
function raumVonGruppe(g){var x=RAEUME.filter(function(y){return y.g.indexOf(g)>=0;})[0];return x?x.k:"flur";}
function raumVonArt(k){k=k||"sonstiges";return SONDER[k]||raumVonGruppe(A.artInfo(k).g);}
function raumVonVertrag(id){var c=A.vertragById(id);return c?raumVonArt(c.art):null;}
function raumVonDok(d){
  if(!d)return null;if(A.istMed(d))return "bad";
  return d.contract_id&&A.vertragById(d.contract_id)?raumVonVertrag(d.contract_id):d.nk_id?"technik":null;
}
/* Frist oder Aufgabe → Zimmer (über ihr Ziel) */
function raumVon(x){
  var m;
  if((m=/^#\/vertrag\?id=([^&]+)/.exec(x.href||"")))return raumVonVertrag(decodeURIComponent(m[1]));
  if((m=/^#\/art\?k=([^&]+)/.exec(x.href||"")))return raumVonArt(m[1]);
  if(/^#\/nebenkosten/.test(x.href||""))return "technik";
  if(/^#\/gesundheit/.test(x.href||""))return "bad";
  return raumVonDok(A.dokById(x.dok||x.id));
}
/* Alles, was Haus und Zimmer zeigen. Beträge und Fristen kommen aus denselben Funktionen wie im bisherigen Design;
   jeder Vertrag liegt in genau einem Zimmer, deshalb ergeben die sechs Beträge die Gesamtsumme. */
function lies(){
  var o={r:{},offen:A.aufgabenOffen(),alle:A.naheTermine(3650),summe:0},rang=Object.keys(A.ARTEN);
  RAEUME.forEach(function(x){o.r[x.k]={k:x.k,akten:[],leer:[],summe:0,termine:[],offen:[],alt:[],doks:[],nVertrag:0};});
  A.aktiveArten().slice().sort(function(a,b){return rang.indexOf(a)-rang.indexOf(b);}).forEach(function(k){
    var x=o.r[raumVonArt(k)],sp=A.spiegelArt(k);x.summe+=A.artMonatskosten(k);
    if(sp){x.akten.push({art:k,sp:sp});return;}
    var l=A.vertraegeDerArt(k);if(!l.length)x.leer.push(k);
    l.forEach(function(c){x.akten.push({art:k,c:c});});
  });
  A.weitereVertraege().forEach(function(c){var x=o.r[raumVonArt(c.art)];x.summe+=A.monatskosten(c);x.akten.push({art:c.art||"sonstiges",c:c});});
  A.CONTRACTS.forEach(function(c){if(A.imArchiv(c))o.r[raumVonArt(c.art)].alt.push(c);});
  o.alle.forEach(function(x){var z=raumVon(x);if(z)o.r[z].termine.push(x);});
  o.offen.forEach(function(x){var z=raumVon(x);if(z)o.r[z].offen.push(x);});
  A.alleDokumente().forEach(function(d){var z=raumVonDok(d);if(z)o.r[z].doks.push(d);});
  RAEUME.forEach(function(x){var z=o.r[x.k];z.summe+=A.nkVorauszahlungMonat(A.CONTRACTS.filter(function(c){return raumVonArt(c.art)===x.k;}));z.nVertrag=z.akten.length;o.summe+=z.summe;});
  o.termine=o.alle.filter(function(x){return x.days<=60;});
  return o;
}
/* Wetter: klar = nichts in den nächsten 60 Tagen, Regen = Offenes ist überfällig oder in 14 Tagen fällig, sonst Wolken */
function wetterArt(d){return !d?"offen":d.offen.some(function(x){return x.days!=null&&x.days<=14;})?"regen":d.termine.length?"knapp":"klar";}
function lichtVon(z){return z.offen.length?1:z.akten.length||z.doks.length?.55:.22;}

/* ================= 5. Seiten ================= */
function wetterBild(w){
  var s=k(8,8,4.6,"#ffc53d")+strich("M8 .9v1.6M8 13.5v1.6M.9 8h1.6M13.5 8h1.6M3 3l1.1 1.1M11.9 11.9l1.1 1.1M3 13l1.1-1.1M11.9 4.1L13 3","#ffc53d",1.5),c=function(f){return p("M5 14.5q-3.5 0-3.5-3t3.2-3.2Q5.5 5 9 5t4.2 3.4Q19 8.6 19 11.6t-3.2 2.9Z",f);};
  return svg(20,20,w==="klar"?'<g transform="translate(2 2)">'+s+'</g>':w==="knapp"?'<g transform="translate(6 -1) scale(.8)">'+s+'</g><g transform="translate(0 2)">'+c("#aebccb")+'</g>':c("#8894a8")+strich("M6 17l-1 2M10.5 17l-1 2M15 17l-1 2","#4c9fd8",1.7),"hx-wb");
}
function briefBild(){return svg(22,18,r(1,2,20,14,"#f3dcc2",2)+p("M1 4q0-2 2-2h16q2 0 2 2l-10 7Z","#e3bf9b")+k(11,10,2.6,"#d8552f"),"hx-bb");}
/* Ordnerfarbe aus dem Namen: derselbe Anbieter behält seine Farbe */
var ORDNERFARBEN=["#c4532d","#2f8077","#d08a14","#7a3b53","#1a7fae","#3f8a5f","#2f5cbb"];
function farbe(s){var n=0,i;for(i=0;i<s.length;i++)n=(n*31+s.charCodeAt(i))%9973;return ORDNERFARBEN[n%7];}
function pfeil(){return ic("right",17);}
function hauswahl(){
  return '<button class="hx-chip" type="button" data-a="hh-switch" aria-label="'+esc(t("Haus wählen"))+'">'+ic("house",17)+'<span class="hx-cn">'+esc(A.HH&&A.HH.name||t("Haushalt"))+'</span>'+ic("down",15)+'</button><span class="hx-luft"></span>'+
    '<button class="hx-chip ah-rund" type="button" data-a="suche" aria-label="'+esc(t("Suchen"))+'">'+ic("search",19)+'</button>';
}
function kopfHaus(){return hauswahl()+(A.alltrackAn()?'<a class="hx-chip hx-ah" href="'+esc(A.ALLTRACK_URL)+'" data-a="alltrack-oeffnen">AllTrack'+ic("extern",16)+'</a>':"");}
function zumHaus(){return '<a class="hx-chip hx-weg" href="#/start" aria-label="'+esc(t("Zum Haus"))+'">'+ic("left",18)+'<span>'+t("Haus")+'</span></a>';}
function kopfZimmer(k){
  return zumHaus()+'<nav class="hx-zw-nav ah-eng" aria-label="'+esc(t("Zimmer"))+'">'+FOLGE.map(function(n){var x=raumInfo(n),l=esc(t(x.l));
    return '<a class="hx-rund'+(n===k?" an":"")+'" href="#/vertraege?r='+n+'" style="--c:#c4532d" aria-label="'+l+'" title="'+l+'"'+(n===k?' aria-current="page"':"")+'>'+ic(x.i,19)+'</a>';}).join("")+'</nav>';
}
function leiste(cur,name){
  var haus=/^(start|vertraege)$/.test(cur)||/^(gesundheit|nebenkosten|nkanalyse)$/.test(name);
  return [["start","house","Haus",haus,name==="start"],["dokumente","folder","Dokumente",!haus&&cur==="dokumente",name==="dokumente"],["neu","plus","Neu",cur==="neu",true],["mehr","more","Mehr",!haus&&cur==="mehr",name==="mehr"]].map(function(x){
    return '<a class="'+(x[0]==="neu"?"lese":"")+'" href="#/'+x[0]+'"'+(x[0]==="neu"?' data-a="neu-blatt" aria-haspopup="dialog"':"")+(x[3]?' aria-current="'+(x[4]?"page":"true")+'"':"")+'>'+ic(x[1],22)+'<span>'+t(x[2])+'</span></a>';}).join("");
}
/* Ein Brief: eine offene Aufgabe mit „Ansehen“, „Später“ und dem Haken für „Erledigt“ */
function briefIcon(x){
  var k=String(x.key||"").split(":")[0];
  return x.level==="red"?"alert":{frist:"clock",termin:"calendar",termin6:"calendar",fsdatum:"calendar",kbest:"doc",abloesen:"doc",frei:"folder",kipend:"sparkles",nkab:"beleg_haus",nkoffen:"beleg_haus",nkfehlt:"beleg_haus",nkvz:"beleg_haus"}[k]||"clock";
}
function brief(x){
  var lv=A.aufgStufe(x),rechts=x.days!=null?A.tageTxt(x.days):x.betrag?eur(x.betrag):"",kls="btn sm ah-soft";
  return '<div class="hx-brief"><div class="sug '+(lv==="red"?"bad":lv==="amber"?"warn":"")+'"><span class="si">'+ic(briefIcon(x))+'</span><div class="sb2">'+
    '<div class="st ah-st"><span>'+A.escPunkt(x.titel)+'</span>'+(rechts?'<b class="ah-tage '+lv+'">'+esc(rechts)+'</b>':"")+'</div>'+
    (x.text?'<div class="sx">'+A.escPunkt(x.text)+'</div>':"")+
    '<div class="sa">'+(x.href?'<a class="'+kls+'" href="'+esc(x.href)+'">'+t("Ansehen")+'</a>':'<button class="'+kls+'" type="button" data-a="'+esc(x.aktion||"noop")+'"'+(x.id?' data-id="'+esc(x.id)+'"':"")+'>'+t("Ansehen")+'</button>')+
      '<button class="btn sm ghost" type="button" data-a="aufg" data-k="'+esc(x.key)+'">'+ic("clock",16)+' '+t("Später")+'</button>'+
      '<button class="btn sm ghost ah-hak" type="button" data-a="erl-ok" data-k="'+esc(x.key)+'" aria-label="'+esc(t("Erledigt")+": "+x.titel)+'" title="'+esc(t("Erledigt"))+'">'+ic("check",17)+'</button></div></div></div></div>';
}
/* d = ganzes Haus oder ein Zimmer (hat k): derselbe Hinweis auf weitere Briefe */
function postZeile(d){
  var n=d.offen.length;
  if(!n&&d.k)return "";
  if(!n)return '<a class="hx-mehrpost" href="#/erledigen">'+ic("check",20)+t("Nichts zu tun")+pfeil()+'</a>';
  return n>1?'<button class="hx-mehrpost" type="button" data-h="post" data-v="1"'+(d.k?' data-r="'+d.k+'"':"")+'>'+briefBild()+tn(n-1,"{0} weiterer Brief im Kasten","{0} weitere Briefe im Kasten")+pfeil()+'</button>':"";
}
function seiteHaus(d){
  var n=d.termine.length,ueber=d.termine.filter(function(x){return x.days<0;}).length;
  var prog='<section class="hx-prog"><a class="hx-pk" href="#/fristen"><span class="lbl">'+t("In den nächsten 60 Tagen")+'</span>'+
      '<span class="big num ah-big">'+(n?tn(n,"{0} Frist","{0} Fristen"):t("Keine Fristen"))+'</span>'+
      '<span class="hx-wt">'+wetterBild(wetterArt(d))+'<span>'+(ueber?tn(ueber,"{0} überfällig","{0} überfällig"):n?tf("nächste {0}",A.tageTxt(d.termine[0].days)):t("Nichts steht an"))+'</span></span></a>'+
    '<button class="hx-saldo" type="button" data-h="dach"><span>'+t("Pro Monat")+(A.energieFehlt()?'<small>'+t("ohne Strom, Gas, Wasser")+'</small>':"")+'</span><b class="num">'+eur0(d.summe)+'</b>'+ic("right",16)+'</button></section>';
  var liste='<section class="hx-karte hx-liste">'+RAEUME.map(function(x){return raumZeile(d.r[x.k],x);}).join("")+'</section>';
  return '<h1 class="sr">'+t("Haus")+'</h1>'+A.appUpdateKarte()+A.teilFehltHtml()+
    '<div class="hx-spalten"><div>'+prog+(d.offen[0]?brief(d.offen[0]):"")+postZeile(d)+A.adminZeile()+'</div><div>'+liste+A.lueckenKarte()+A.zuletztBlock()+'</div></div>';
}
function raumZeile(z,x){
  var eil=z.termine.filter(function(y){return y.level==="red";})[0],nv=z.nVertrag,sub;
  sub=x.k==="bad"&&z.doks.filter(A.istMed).length?tn(z.doks.filter(A.istMed).length,"{0} Dokument","{0} Dokumente"):nv?tn(nv,"{0} Vertrag","{0} Verträge"):t("noch nichts hinterlegt");
  if(x.k==="flur"&&nv)sub=tn(nv,"{0} Eintrag","{0} Einträge");
  return '<a class="hx-zeile" href="#/vertraege?r='+x.k+'"><span class="cb ah-cb">'+ic(x.i,20)+'</span><span class="hx-zt"><b>'+esc(t(x.l))+'</b><small>'+sub+(eil?' · <span class="neg-t">'+esc(eil.days<0?t("überfällig"):tf("Frist {0}",A.tageTxt(eil.days)))+'</span>':"")+'</small></span>'+
    '<span class="hx-zv"><b class="num">'+(z.summe>0?eur0(z.summe):"")+'</b></span>'+pfeil()+'</a>';
}
/* ---- Zimmer ---- */
/* was an einem Vertrag als Nächstes ansteht: der nähere von Kündigungstag und Pflichttermin */
function naechstes(c){
  var f=A.fristInfo(c),w=A.terminInfo(c),nah=f.days!=null&&f.days<=60;
  if(w&&w.days!=null&&(f.days==null||w.days<f.days))return {l:w.level,s:w.label};
  if(nah)return {l:f.level,s:t("Letzter Kündigungstag")+": "+A.fmtDate(f.lastDay)};
  return f.label?{l:f.level,s:f.label}:w?{l:w.level,s:w.label}:null;
}
/* Vertrag als Ordner: Farbe je Anbieter, Logo oder Symbol auf dem Etikett */
function akte(x,ohnePreis){
  var a=A.artInfo(x.art),c=x.c,e=x.sp?A.energieInfo(x.sp)||{}:null,name=(e?e.anbieter:c.anbieter)||a.label,art=name===a.label?"":a.label,s=null,kz="",preis="",ziel,pn;
  if(e){
    ziel="#/art?k="+x.art;preis=e.abschlag?eur0(e.abschlag):"";
    var te=x.termin;s=A.energieKuenftig(e)?{l:"blue",s:tf("ab {0}",A.fmtDate(e.ab))}:te?{l:te.level,s:te.text}:null;
  }else{
    ziel="#/vertrag?id="+c.id;s=naechstes(c);preis=A.slotKosten(A.monatskosten(c),[c]);
    var fz=A.fahrzeugVon(c);if(fz&&fz.kz)kz=A.kzHtml(fz.kz);
    pn=A.personName(c.person_id);if(pn&&pn!==c.anbieter)art+=(art?" · ":"")+pn;
  }
  if(x.brief===ziel)s=null;   /* steht schon im Brief darüber */
  return '<a class="ah-ordner" href="'+esc(ziel)+'"><span class="ah-ruecken" style="--o:'+farbe(name+x.art)+'">'+A.anbieterKachel(name,sym(a.icon,19),"ah-etikett",19)+'</span>'+
    '<span class="hx-zt">'+(art||e?'<small>'+esc(art)+(e?' <span class="mlink">'+t("aus AllTrack")+'</span>':"")+'</small>':"")+'<b>'+esc(name)+'</b>'+kz+
    (s?'<small class="ah-fr"><span class="dot '+s.l+'"></span><span>'+esc(s.s)+'</span></small>':"")+'</span>'+
    (preis&&!ohnePreis?'<b class="num ah-eur">'+preis+'</b>':"")+pfeil()+'</a>';
}
/* „Hinzufügen“: noch leere Arten dieses Zimmers aufklappen, sonst gleich das Blatt „Neu“ */
function dazu(z){
  if(!z.leer.length)return '<a class="ah-dazu" href="#/neu" data-a="neu-blatt" aria-haspopup="dialog">'+ic("plus",18)+t("Hinzufügen")+'</a>';
  var id="hx-"+z.k,auf=!!A.LEER_AUF[id];
  return '<button class="ah-dazu" type="button" data-a="leer-auf" data-k="'+id+'" aria-expanded="'+auf+'">'+ic("plus",18)+'<span>'+t("Hinzufügen")+(auf?"":'<small>'+esc(z.leer.map(function(k){return A.artInfo(k).label;}).join(", "))+'</small>')+'</span>'+ic("down",17)+'</button>'+
    (auf?'<div class="ah-leer">'+z.leer.map(function(k){var a=A.artInfo(k);return '<a class="hx-zeile" href="#/neu?art='+k+'"><span class="cb ah-cb">'+ic(a.icon,19)+'</span><span class="hx-zt"><b>'+esc(a.label)+'</b>'+(a.spiegel&&A.energieFehlt()?'<small>'+t("nicht geladen")+'</small>':"")+'</span>'+ic("plus",17)+'</a>';}).join("")+
      '<a class="hx-zeile" href="#/neu" data-a="neu-blatt" aria-haspopup="dialog"><span class="cb ah-cb">'+ic("doc",19)+'</span><span class="hx-zt"><b>'+t("Etwas anderes")+'</b></span>'+ic("plus",17)+'</a></div>':"");
}
function paar(a,b){function z(x){return '<div><span>'+x[0]+'</span><b class="num '+(x[2]||"")+'">'+x[1]+'</b></div>';}return '<div class="hx-paar">'+z(a)+z(b)+'</div>';}
function fristPaar(z){
  var x=z.termine[0];if(!x)return [t("Nächste Frist"),t("keine")];
  return [t("Nächste Frist"),esc(x.days<=60?A.tageTxt(x.days):A.fmtDate(A.plusTage(A.todayISO(),x.days))),x.level==="red"?"neg-t":x.level==="amber"?"warn-t":""];
}
function medDaten(z){
  var l=z.doks.filter(A.istMed).slice().sort(A.medNeuesteZuerst),j=A.todayISO().slice(0,4);
  return {alle:l,jahr:j,summe:A.medSumme(l.filter(function(d){return A.medDatum(d).slice(0,4)===j;}))};
}
function seiteZimmer(d,k){
  var x=raumInfo(k),z=d.r[k],sub,links,p;
  if(k==="bad"){
    var m=medDaten(z);sub=tn(m.alle.length,"{0} Dokument","{0} Dokumente");
    p=paar([tf("Arztkosten {0}",m.jahr),eur0(m.summe)],[t("Zuletzt"),m.alle.length?A.fmtDate(A.medDatum(m.alle[0])):"–"]);
    links=m.alle.length?'<section class="card ah-blaetter">'+m.alle.slice(0,4).map(function(q){return A.medZeile(q);}).join("")+'<a class="lnk" href="#/gesundheit">'+(m.alle.length>4?tf("Alle {0} anzeigen",m.alle.length):t("Alle anzeigen"))+'</a></section>'
      :'<section class="card"><div class="empty"><div class="ei">'+ic("health",28)+'</div><h2>'+t("Noch keine Arztdokumente")+'</h2><div class="factions" style="margin-top:12px"><button class="btn" type="button" data-a="scan" data-med="1">'+ic("camera")+' '+t("Arztdokument scannen")+'</button></div></div></section>';
  }else{
    sub=!z.nVertrag?t("noch nichts hinterlegt"):k==="flur"?tn(z.nVertrag,"{0} Eintrag","{0} Einträge"):tn(z.nVertrag,"{0} Vertrag","{0} Verträge");
    if(k==="technik"&&A.alltrackAn())sub+=' · <a class="mlink" href="'+esc(A.ALLTRACK_URL)+'" data-a="alltrack-oeffnen">'+t("Zähler in AllTrack")+'</a>';
    p=paar([t("Pro Monat"),eur0(z.summe)],fristPaar(z));
    links='<section class="hx-karte ah-liste">'+z.akten.map(function(y){y.brief=z.offen[0]&&z.offen[0].href;if(y.sp)y.termin=z.termine.filter(function(q){return q.days<=60&&q.href==="#/art?k="+y.art;})[0];return akte(y);}).join("")+dazu(z)+'</section>';
  }
  return '<div class="hx-spalten zimmer"><div><div class="hx-zimmerkopf"><h1>'+esc(t(x.l))+'</h1><p>'+sub+'</p></div>'+p+(k==="technik"?A.teilFehltHtml():"")+(z.offen[0]?'<div class="ah-post">'+brief(z.offen[0])+postZeile(z)+'</div>':"")+links+'</div><div>'+kommode(d,k)+'</div></div>';
}
/* Kommode: was es zu diesem Zimmer noch gibt – je Schublade [Kennung, Titel, Unterzeile, rechts] */
function laden(d,k){
  var z=d.r[k],l=[],n;
  function dazuLade(id,ti,su,re){l.push([id,ti,su,re||""]);}
  if(k==="bad"){
    if(z.akten.length||z.leer.length)dazuLade("vertrag",t("Verträge"),z.akten.length?z.akten.map(function(y){return A.artInfo(y.art).label;}).join(", "):t("noch nichts hinterlegt"),z.summe>0?'<b class="num">'+eur0(z.summe)+'</b>':"");
    var m=medDaten(z),g=A.medArztGruppen(m.alle);
    if(g.length){dazuLade("arzt",t("Ärzte"),tn(g.length,"{0} Praxis","{0} Praxen"));dazuLade("steuer",t("Arztkosten"),t("für die Steuer"),m.summe>0?'<b class="num">'+eur0(m.summe)+'</b>':"");}
  }else dazuLade("dok",t("Dokumente"),z.doks.length?tn(z.doks.length,"{0} Dokument","{0} Dokumente"):t("noch nichts hinterlegt"));
  n=z.termine.length;
  if(n||k!=="bad")dazuLade("frist",t("Fristen"),n?tf("nächste am {0}",A.fmtDate(A.plusTage(A.todayISO(),z.termine[0].days))):t("Keine Fristen"),z.termine.filter(function(x){return x.level==="red";}).length?'<span class="hx-pkt">'+z.termine.filter(function(x){return x.level==="red";}).length+'</span>':"");
  if(k==="technik"){var nk=A.nkSortiert(),nl=nk[nk.length-1],e=nl?A.nkErgebnis(nl):null;dazuLade("nk",t("Nebenkosten"),nl?tf("Abrechnung {0}",A.nkLabel(nl)):t("Noch keine Abrechnung"),e!=null&&Math.abs(e)>=.5?'<b class="num '+(e<0?"pos-t":"neg-t")+'">'+(e<0?"+":"−")+eur0(Math.abs(e))+'</b>':"");}
  if(z.alt.length)dazuLade("alt",t("Beendet"),tn(z.alt.length,"{0} Vertrag","{0} Verträge"));
  return l;
}
function kommode(d,k){
  var l=laden(d,k),auf=HX.lade[k];
  return '<section class="hx-kommode">'+l.map(function(x){var o=auf===x[0];
    return '<div class="hx-lade'+(o?" offen":"")+'"><button class="hx-front" type="button" data-h="lade" data-r="'+k+'" data-v="'+x[0]+'" aria-expanded="'+o+'" aria-controls="hxf_'+x[0]+'"><span class="hx-lt"><b>'+x[1]+'</b><small>'+esc(x[2])+'</small></span>'+x[3]+'<i class="hx-griff"></i></button>'+
      '<div class="hx-fach" id="hxf_'+x[0]+'">'+(o?'<div class="hx-inhalt">'+ladeInnen(d,k,x[0])+'</div>':"")+'</div></div>';}).join("")+'</section>';
}
function ladeInnen(d,k,was){
  var z=d.r[k],alles=HX.lade[k+"_alle"]===was,max=8;
  function kurz(l,f){return l.slice(0,alles?l.length:max).map(f).join("")+(l.length>max&&!alles?'<button class="lnk" type="button" data-h="alles" data-r="'+k+'" data-v="'+was+'">'+tf("Alle {0} anzeigen",l.length)+'</button>':"");}
  function leer(s){return '<p class="hint">'+s+'</p>';}
  if(was==="dok")return z.doks.length?'<div class="ah-blaetter">'+kurz(z.doks,function(q){return A.blickZeile(q,"d-open",A.dokKurzInhalt(q));})+'</div>':leer(t("noch nichts hinterlegt"));
  if(was==="frist")return z.termine.length?kurz(z.termine,A.terminZeile):leer(t("Keine Fristen"));
  if(was==="vertrag")return '<div class="ah-liste">'+z.akten.map(function(y){return akte(y);}).join("")+dazu(z)+'</div>';
  if(was==="alt")return '<div class="ah-liste">'+kurz(z.alt,function(c){return akte({art:c.art||"sonstiges",c:c},true);})+'</div>';
  if(was==="nk"){
    var nk=A.nkSortiert().reverse();
    return (nk.length?kurz(nk,function(n){var e=A.nkErgebnis(n);return '<a class="hx-zeile" href="#/nebenkosten?id='+esc(n.id)+'"><span class="cb ah-cb">'+ic("beleg_haus",19)+'</span><span class="hx-zt"><b>'+esc(A.nkLabel(n))+'</b><small>'+(e==null?t("noch nicht erfasst"):e<0?t("Guthaben"):t("Nachzahlung"))+'</small></span><span class="hx-zv"><b class="num '+(e<0?"pos-t":"")+'">'+(e!=null?eur0(Math.abs(e)):"")+'</b></span>'+pfeil()+'</a>';}):"")+
      '<a class="lnk" href="#/nebenkosten">'+(nk.length?t("Vergleich und Auswertung"):t("Abrechnung hinzufügen"))+'</a>';
  }
  var m=medDaten(z);
  if(was==="arzt")return kurz(A.medArztGruppen(m.alle),function(l){var a=l[0],s=A.medSumme(l),n=a.arzt||t("Ohne Arztangabe");
    return '<button class="hx-zeile" type="button" data-h="arzt" data-v="'+esc(a.arzt||"")+'"><span class="cb ah-cb">'+sym(A.fachInfo(a.fachrichtung||"sonstiges").icon,19)+'</span><span class="hx-zt"><b>'+esc(n)+'</b><small>'+tf("{0} Dok.",l.length)+' · '+esc(tf("zuletzt {0}",A.fmtDate(A.medDatum(a))))+'</small></span><span class="hx-zv"><b class="num">'+(s>0?eur0(s):"")+'</b></span>'+pfeil()+'</button>';});
  if(was==="steuer"){
    var j={};m.alle.forEach(function(q){if(q.betrag!=null){var y=A.medDatum(q).slice(0,4);j[y]=(j[y]||0)+Number(q.betrag);}});var jl=Object.keys(j).sort().reverse();
    return (jl.length?jl.map(function(y){return '<div class="ah-jahr"><span>'+esc(y)+'</span><b class="num">'+eur(j[y])+'</b></div>';}).join("")+'<button class="btn ghost full" type="button" data-a="med-csv" style="margin-top:10px">'+ic("doc")+' '+t("Steuerübersicht (CSV)")+'</button>':leer(t("Noch keine Beträge")));
  }
  return "";
}
/* ---- Nach dem Ablegen: das Dokument liegt in seinem Zimmer ---- */
function seiteFertig(dok,k){
  var c=dok.contract_id?A.vertragById(dok.contract_id):null,x=raumInfo(k);
  return '<div class="hx-fertig"><h1>'+t("Liegt im Ordner")+'</h1><p>'+esc(A.docTitel(dok))+'</p></div>'+
    (c?'<section class="hx-karte ah-liste">'+akte({art:c.art||"sonstiges",c:c})+'</section>':"")+
    '<div class="factions" style="margin-top:14px"><a class="btn full" href="#/vertraege?r='+k+'">'+ic(x.i,19)+' '+t(x.hin)+'</a><a class="btn ghost full" href="#/start">'+t("Zum Haus")+'</a></div>';
}
/* ---- Unter dem Dach: Kosten je Bereich, Notfallmappe, Archiv ---- */
function dachZettel(d){
  var i=0,l=RAEUME.filter(function(x){return d.r[x.k].summe>0||d.r[x.k].nVertrag;}),alt=A.CONTRACTS.some(A.imArchiv);
  if(!l.length)l=RAEUME;
  return '<div class="hx-zs ah-zs">'+l.map(function(x){return '<a class="hx-zet" href="#/vertraege?r='+x.k+'" style="--n:'+(i++)+'"><span class="hx-zt"><b>'+esc(t(x.l))+'</b></span><b class="num">'+eur0(d.r[x.k].summe)+'</b></a>';}).join("")+'</div>'+
    '<div class="ah-paar"><a class="hx-zet" href="#/kosten" style="--n:'+(i++)+'">'+ic("euro",18)+'<span>'+t("Kosten")+'</span></a>'+
    (A.CONTRACTS.length?'<button class="hx-zet" type="button" data-a="mappe-blatt" style="--n:'+(i++)+'">'+ic("schild_person",18)+'<span>'+t("Notfallmappe")+'</span></button>':"")+
    (alt?'<a class="hx-zet" href="#/archiv" style="--n:'+(i++)+'">'+ic("kiste",18)+'<span>'+t("Archiv")+'</span></a>':"")+'</div>';
}
/* ---- Briefkasten: alle Briefe, aus einem Zimmer heraus nur dessen ---- */
function postBlatt(){
  var l=HX.briefRaum?lies().r[HX.briefRaum].offen:A.aufgabenOffen(),n=l.length,i=((HX.brief%n)+n)%n;
  A.openModal('<h2 class="mhead">'+t(HX.briefRaum?raumInfo(HX.briefRaum).l:"Briefkasten")+'</h2>'+
    (n?'<div class="hx-post">'+brief(l[i])+(n>1?'<div class="hx-blaettern"><button class="ibtn" type="button" data-h="brief" data-v="-1" aria-label="'+esc(t("Vorheriger Brief"))+'">'+ic("right",20)+'</button><span aria-live="polite">'+tf("{0} von {1}",i+1,n)+'</span><button class="ibtn" type="button" data-h="brief" data-v="1" aria-label="'+esc(t("Nächster Brief"))+'">'+ic("right",20)+'</button></div>':"")+'</div>'
      :'<div class="aufleer">'+ic("check",18)+'<span>'+t("Nichts zu tun")+'</span></div>')+
    '<div class="factions"><a class="btn ghost full" href="#/erledigen">'+t("Alle anzeigen")+'</a></div>'+A.blattZu());
}

/* ================= 6. Zeichnen und Bedienung ================= */
/* Welche Seite gehört zur Adresse? Haus und Zimmer zeichnet das Haus selbst; alle anderen Seiten kommen fertig aus index.html
   (o.inhalt) und liegen im selben Papier. */
function seite(o){
  var n=o.name,q=o.params||{},laedt='<div class="sk" style="height:96px"></div><div class="sk" style="height:150px;margin-top:12px"></div><div class="sk" style="height:220px;margin-top:12px"></div>';
  function b(blick,raum,html,mehr){return Object.assign({blick:blick,raum:raum,html:html,key:blick+"|"+(raum||"")},mehr||{});}
  if(o.laedt)return b("haus",null,laedt,{aus:true,laedt:true,kopf:o.laedt===2?null:""});
  if(o.fehler)return b("haus",null,o.inhalt,{aus:true});
  var d=lies(),k;
  if(n==="start"&&o.eigen){
    var dok=q.d?A.dokById(q.d):null,ziel=raumVonDok(dok);
    if(dok&&ziel)return b("haus",null,seiteFertig(dok,ziel),{key:"fertig|"+dok.id,d:d,nur:ziel});
    return b("haus",null,seiteHaus(d),{d:d,kopf:kopfHaus()});
  }
  k=n==="vertraege"&&o.eigen?(raumInfo(q.r)?q.r:q.g?raumVonGruppe(q.g):null):null;
  if(k)return b("zimmer",k,seiteZimmer(d,k),{d:d,kopf:kopfZimmer(k)});
  /* bisherige Seiten: Haus-Umschalter und Suche wandern aus dem Papier in den Kopf, Rückwege führen ins Zimmer */
  var s=o.inhalt,tb=A.topBar(),mitKopf=s.indexOf(tb)===0||/^(neu|dokumente|ablage)$/.test(n)&&!/class="back"/.test(s);
  if(s.indexOf(tb)===0)s=s.slice(tb.length);
  k=n==="vertrag"?raumVonVertrag(q.id):n==="art"?raumVonArt(q.k):n==="gesundheit"&&!q.doc?"bad":n==="nebenkosten"&&!q.id&&q.von!=="vertrag"?"technik":null;
  if(k)s=rueckweg(s,n==="gesundheit"||n==="nebenkosten"?"#/dokumente":"#/vertraege","#/vertraege?r="+k,t(n==="gesundheit"?"Zurück":raumInfo(k).l));
  s=rueckweg(s,"#/start","#/start",t("Haus"));
  if(n==="archiv")s=rueckweg(s,"#/vertraege","#/start",t("Haus"));
  return b("fern",null,s,{key:n+"|"+(q.id||q.k||q.doc||q.tab||""),kopf:mitKopf?hauswahl():"",frisch:true,ohneLeiste:!!o.ohne,form:n==="formular"||n==="suche",d:d});
}
/* Rückweg umbiegen: nur der erste „Zurück“-Link der Seite, nur wenn er genau dorthin zeigt */
function rueckweg(html,alt,neu,label){
  var a='<a class="back" href="'+alt+'">',i=html.indexOf('<a class="back"');if(i<0||html.substr(i,a.length)!==a)return html;
  var e=html.indexOf("</a>",i),svg=html.indexOf("</svg>",i);if(e<0||svg<0||svg>e)return html;
  return html.slice(0,i)+'<a class="back" href="'+neu+'">'+html.slice(i+a.length,svg+6)+" "+esc(label)+html.slice(e);
}
function aufbauen(root){
  root.innerHTML='<div class="hx" id="hx"><section class="hx-buehne" aria-label="'+esc(t("Haus"))+'"><div class="hx-bild"></div><div class="hx-kopf"></div><div class="hx-zettel" hidden></div></section><main class="main hx-papier" id="main"></main><nav class="hx-leiste" aria-label="'+esc(t("Hauptnavigation"))+'"></nav></div>';
  buehne=root.querySelector(".hx-buehne");bild=root.querySelector(".hx-bild");
  HX.papier=null;HX.key=null;HX.kopf=null;HX.leiste=null;HX.erst=true;HX.licht={};HX.dach=false;HX.bau=null;
}
function schluessel(e){return e&&e.getAttribute?["data-a","data-h","data-v","data-r","data-k","data-id","href","id"].map(function(n){return e.getAttribute(n)||"";}).join("|"):"";}
/* o: {name, params, inhalt, cur, ohne, eigen, fehler, laedt} */
function zeichne(o){
  var root=$("#root"),d=document.documentElement;
  if(!HX.an){HX.an=true;d.classList.add("haus");}
  if(!$("#hx")||$("#hx").parentNode!==root)aufbauen(root);
  d.classList.toggle("hx-auto",A.themeWahl()==="auto");
  stimmungSetzen();
  var s=seite(o),main=$("#main"),neueSeite=HX.key!==s.key;
  if(neueSeite&&HX.dach)HX.dach=false;
  /* Bühne neu bauen, wenn sich etwas Gezeichnetes ändert: Kennzeichen, Nachbarn, Sprache */
  var bau=[o.laedt?"":schild().kz,A.HOUSEHOLDS.length,A.sprache()].join("|");
  if(HX.bau!==bau){HX.bau=bau;buehneBauen();HX.erst=HX.erst||!HX.key;}
  HX.vh=window.innerHeight;HX.vw=window.innerWidth;HX.oben=messeOben();
  /* 1. alte Lage merken, 2. alles einsetzen, 3. das Papier von der alten zur neuen Lage gleiten lassen */
  var vorher=!HX.erst&&neueSeite&&!breit()?main.getBoundingClientRect().top:null;
  HX.blick=s.blick;HX.raum=s.raum;
  buehne.setAttribute("data-blick",s.blick);buehne.setAttribute("data-dach",HX.dach?"auf":"zu");
  d.classList.toggle("hx-ohne",!!s.ohneLeiste);
  var kopf=s.kopf!=null?s.kopf:kopfHaus(),ke=buehne.querySelector(".hx-kopf");
  if(HX.kopf!==kopf){HX.kopf=kopf;ke.innerHTML=kopf;}
  var le=$(".hx-leiste"),lh=s.ohneLeiste||s.laedt?"":leiste(o.cur,o.name);if(HX.leiste!==lh){HX.leiste=lh;le.innerHTML=lh;le.hidden=!lh;}
  main.className="main hx-papier"+(s.form?" m-form":"")+" b-"+s.blick;
  if(s.frisch||HX.papier!==s.html||HX.papierDom!==main.innerHTML){
    var ak=main.contains(document.activeElement)?schluessel(document.activeElement):null;
    main.innerHTML=s.html;HX.papier=s.html;HX.papierDom=main.innerHTML;
    if(ak&&!neueSeite&&!s.form)[].some.call(main.querySelectorAll("a,button,input,select,[tabindex]"),function(e){if(schluessel(e)!==ak)return false;try{e.focus({preventScroll:true});}catch(x){}return true;});
  }
  if(neueSeite&&!HX.erst)window.scrollTo(0,0);
  zimmerDaten(s);zettelZeigen(s.d);kameraSetzen(HX.erst||ruhig());
  if(neueSeite&&!HX.erst&&!ruhig()){
    if(vorher!=null){var dy=kl(vorher-main.getBoundingClientRect().top,-420,420);if(Math.abs(dy)>2)main.animate([{transform:"translateY("+dy+"px)"},{transform:"none"}],{duration:480,easing:"cubic-bezier(.3,.85,.25,1)"});}
    main.classList.remove("hx-neu");void main.offsetWidth;main.classList.add("hx-neu");
  }
  passend();
  HX.key=s.key;HX.erst=false;ruhen();
  if(s.nur){var von=HX.wurf;HX.wurf=null;ablegen(s.nur,von===o.params.d&&!ruhig());}
}
function messeOben(){var e=buehne.querySelector(".hx-kopf");if(!e)return 0;return parseFloat(getComputedStyle(e).getPropertyValue("padding-top"))-10||0;}
/* Licht, Wetter, Zahlen an den Zimmern, Post: was auf der Bühne zu sehen ist */
function zimmerDaten(s){
  var d=s.aus?null:s.d,o={},hb=s.blick==="haus"&&!s.laedt;
  buehne.setAttribute("data-w",wetterArt(d));
  RAEUME.forEach(function(x){
    var z=d&&d.r[x.k],n=z?z.offen.length:0,e=bild.querySelector('[data-zz="'+x.k+'"]'),sr=bild.querySelector('.hx-tuer[data-zi="'+x.k+'"] .sr');
    o[x.k]=!z?.04:s.nur?(x.k===s.nur?1.1:.25):lichtVon(z);
    e.hidden=!n;e.textContent=n;
    sr.textContent=t(x.l)+(z&&z.summe>0?", "+tf("{0} im Monat",eur0(z.summe)):"")+(n?", "+tf("{0} zu erledigen",n):"");
  });
  lichtSetzen(o);
  var n=d?d.offen.length:0,ka=bild.querySelector(".hx-kasten"),kz=ka.querySelector(".hx-kzahl");
  ka.classList.toggle("voll",n>0);ka.setAttribute("aria-label",n?t("Briefkasten")+": "+tn(n,"{0} Brief","{0} Briefe"):t("Briefkasten"));kz.hidden=!n;kz.textContent=n;
  /* außerhalb der Hausansicht sind Türen, Kasten und Dach nicht erreichbar */
  [].forEach.call(bild.querySelectorAll(".hx-tuer,.hx-kasten,.hx-dachknopf"),function(e){e.tabIndex=hb&&d?0:-1;e.setAttribute("aria-hidden",hb&&d?"false":"true");});
  bild.querySelector(".hx-dachknopf").disabled=!hb||!d;
}
function zettelZeigen(d){
  var z=buehne.querySelector(".hx-zettel");
  if(!HX.dach){z.hidden=true;return;}
  var h=dachZettel(d||lies());if(HX.zettel!==h||z.hidden){HX.zettel=h;z.innerHTML=h;}
  z.hidden=false;
}
function dachSchalten(auf){
  if(HX.blick!=="haus"||bild.querySelector(".hx-dachknopf").disabled)return;
  HX.dach=auf==null?!HX.dach:auf;
  buehne.setAttribute("data-dach",HX.dach?"auf":"zu");
  bild.querySelector(".hx-dachknopf").setAttribute("aria-expanded",HX.dach);
  zettelZeigen();kameraSetzen(ruhig());
  if(HX.dach&&window.scrollY>0)window.scrollTo({top:0,behavior:ruhig()?"auto":"smooth"});
}
/* Das Blatt fliegt vom Papier in sein Zimmer, dort geht das Licht an. Die Seite darunter ist die ganze Zeit bedienbar. */
function ablegen(zi,mitFlug){
  if(!mitFlug)return;
  var o={};RAEUME.forEach(function(x){o[x.k]=.12;});lichtSetzen(o);
  var e=document.createElement("div");e.className="ah-brief";e.setAttribute("aria-hidden","true");
  e.innerHTML=svg(46,58,p("M2 2h30l12 12v42H2Z","#fffaf2")+p("M32 2v12h12Z","#e3d3ba")+strich("M9 24h28M9 31h28M9 38h18","#b7a68f",3)+k(35,45,5,"#d8552f"));
  buehne.appendChild(e);
  setTimeout(function(){
    if(!bild||!e.parentNode){e.remove();return;}
    var z=bild.querySelector('.hx-tuer[data-zi="'+zi+'"]').getBoundingClientRect(),q=buehne.getBoundingClientRect();
    var x0=q.width/2-23,y0=Math.min(q.height,window.innerHeight)-(breit()?160:30),x1=z.left-q.left+z.width/2-23,y1=z.top-q.top+z.height/2-29,hoch=Math.min(150,y0-20);
    function an(){e.remove();if(!bild)return;var l={};RAEUME.forEach(function(x){l[x.k]=x.k===zi?1.1:.25;});lichtSetzen(l);}
    e.animate([{transform:"translate("+x0+"px,"+y0+"px) scale(1.5)",opacity:0},{transform:"translate("+x0+"px,"+(y0-hoch)+"px) scale(1.5) rotate(-6deg)",opacity:1,offset:.35},{transform:"translate("+x0+"px,"+(y0-hoch)+"px) scale(1.5) rotate(4deg)",opacity:1,offset:.55},{transform:"translate("+x1+"px,"+y1+"px) scale(.35) rotate(-14deg)",opacity:1,offset:.95},{transform:"translate("+x1+"px,"+y1+"px) scale(.2)",opacity:0}],{duration:1500,easing:"ease-in-out",fill:"both"}).onfinish=an;
  },60);
}
function passend(){
  [].forEach.call(document.querySelectorAll(".hx-pk .big"),function(e){
    var g=document.createRange(),f=1;g.selectNodeContents(e);e.style.removeProperty("--k");
    for(var i=0;i<4;i++){var w=g.getBoundingClientRect().width,b=e.clientWidth;if(!(b>0)||w<=b)return;f*=b/w*.99;e.style.setProperty("--k",f.toFixed(4));}
  });
}
/* Bewegungen ruhen, wenn das Papier die Bühne verdeckt */
function ruhen(){
  if(!HX.an||!buehne)return;
  var y=window.scrollY||0,zu=!breit()&&y>HX.hoehe-40;
  buehne.classList.toggle("hx-ruht",zu||document.visibilityState==="hidden");
  var dc=document.documentElement.classList,hoch=!breit()&&y>HX.hoehe-HX.oben-30;if(hoch!==dc.contains("hx-hoch")){dc.toggle("hx-hoch",hoch);A.systemLeisten();}
  if(!breit())tiefe(0,kl(-y/260,-1.4,0));
}
function lade(b){
  var k=b.getAttribute("data-r"),was=b.getAttribute("data-v"),zu=HX.lade[k]===was,fach=document.getElementById("hxf_"+was),alt=HX.lade[k]&&!zu?document.getElementById("hxf_"+HX.lade[k]):null;
  HX.lade[k]=zu?null:was;HX.lade[k+"_alle"]=null;
  function schliesse(f){var l=f.parentNode;l.classList.remove("offen");l.firstChild.setAttribute("aria-expanded","false");if(ruhig()){f.innerHTML="";return;}
    var a=f.animate([{height:f.offsetHeight+"px"},{height:"0px"}],{duration:240,easing:"cubic-bezier(.3,.8,.3,1)"});f.style.height="0px";a.onfinish=function(){if(!l.classList.contains("offen"))f.innerHTML="";f.style.height="";};}
  HX.papier=null;   /* das Papier wurde von Hand geändert – beim nächsten Zeichnen vollständig neu */
  if(zu){schliesse(fach);return;}
  if(alt)schliesse(alt);
  fach.style.height="";fach.innerHTML='<div class="hx-inhalt">'+ladeInnen(lies(),k,was)+'</div>';fach.parentNode.classList.add("offen");b.setAttribute("aria-expanded","true");
  if(!ruhig())fach.animate([{height:"0px"},{height:fach.offsetHeight+"px"}],{duration:300,easing:"cubic-bezier(.25,.9,.3,1)"});
  setTimeout(function(){var q=b.getBoundingClientRect();if(q.height&&(q.top<(HX.oben||0)||q.top>window.innerHeight*.72))b.scrollIntoView({block:"start",behavior:ruhig()?"auto":"smooth"});},310);
}
/* eigene Knöpfe (data-h); läuft vor dem allgemeinen Klick-Verteiler */
document.addEventListener("click",function(e){
  if(!HX.an||!e.target.closest)return;
  var b=e.target.closest("[data-h]"),l;
  if(HX.dach&&!e.target.closest(".hx-zettel")&&!(b&&b.getAttribute("data-h")==="dach")&&buehne.contains(e.target)){dachSchalten(false);if(!e.target.closest(".hx-kopf")){e.preventDefault();e.stopPropagation();return;}}
  if(!b){
    /* „Ansehen“ im Briefkasten führt manchmal auf die Seite, die schon offen ist – dann nur das Blatt schließen */
    l=e.target.closest(".hx-post a[href],#modalBox a[href]");if(l&&l.getAttribute("href")===location.hash){e.preventDefault();A.closeModal(true);}
    return;
  }
  var a=b.getAttribute("data-h"),v=b.getAttribute("data-v");
  if(a==="dach")dachSchalten();
  else if(a==="post"){HX.brief=Number(v)||0;HX.briefRaum=b.getAttribute("data-r");postBlatt();}
  else if(a==="brief"){HX.brief+=Number(v);postBlatt();var f=document.querySelector('#modalBox [data-h="brief"][data-v="'+v+'"]');if(f)f.focus();}
  else if(a==="lade")lade(b);
  else if(a==="alles"){HX.lade[b.getAttribute("data-r")+"_alle"]=v;HX.papier=null;A.render();}
  else if(a==="arzt")A.medSuche(v);
},true);
/* ---- Wischen: im Zimmer zum Nachbarzimmer, vor dem Haus zum Nachbarhaus ---- */
var ZUG=null;
document.addEventListener("pointerdown",function(e){
  if(HX.an&&!(e.button>0)&&buehne&&buehne.contains(e.target)&&!breit()&&e.pointerType!=="mouse")ZUG={x:e.clientX,y:e.clientY,t:Date.now(),id:e.pointerId};
});
document.addEventListener("pointermove",function(e){
  if(HX.an&&!ZUG&&breit()&&e.pointerType==="mouse"&&buehne&&buehne.contains(e.target))tiefe((e.clientX/buehne.clientWidth-.5)*1.4,(e.clientY/window.innerHeight-.5)*1.2);
});
document.addEventListener("pointerup",function(e){
  var z=ZUG;if(!z||z.id!==e.pointerId)return;ZUG=null;
  var dx=e.clientX-z.x,dy=e.clientY-z.y;if(!HX.an||Math.abs(dx)<48||Math.abs(dy)>60||Date.now()-z.t>700||A.gesperrt())return;
  if(HX.blick==="zimmer")nachbarZimmer(dx<0?1:-1);
  else if(HX.blick==="haus"&&!HX.dach)nachbarHaus(dx<0?1:-1);
});
document.addEventListener("pointercancel",function(){ZUG=null;});
function nachbarZimmer(d){var i=FOLGE.indexOf(HX.raum)+d;if(FOLGE[i])A.go("#/vertraege?r="+FOLGE[i]);}
/* mehrere Häuser stehen nebeneinander in der Straße */
var UMZUG=false;
function nachbarHaus(d){
  var hs=A.HOUSEHOLDS;if(hs.length<2||UMZUG||!A.HH)return;
  var i=hs.findIndex(function(h){return h.id===A.HH.id;})+d,z=hs[(i+hs.length)%hs.length],b=bild;UMZUG=true;
  if(!ruhig())b.animate([{transform:"none",opacity:1},{transform:"translateX("+(-d*34)+"%)",opacity:0}],{duration:240,easing:"ease-in",fill:"forwards"});
  function da(){
    UMZUG=false;b.getAnimations().forEach(function(x){if(x.effect&&x.effect.target===b)x.cancel();});
    if(!ruhig()&&bild===b)b.animate([{transform:"translateX("+(d*30)+"%)",opacity:.2},{transform:"none",opacity:1}],{duration:320,easing:"cubic-bezier(.3,.85,.25,1)"});
  }
  A.haushaltSetzen(z.id).then(da,da);
}
/* in der Fangphase: Esc schließt sonst erst das Blatt (index.html), und hier sähe es aus, als wäre keins offen gewesen */
document.addEventListener("keydown",function(e){
  if(!HX.an||e.altKey||e.ctrlKey||e.metaKey||A.gesperrt()||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))return;
  if(e.key==="Escape"){if(HX.dach)dachSchalten(false);else if(HX.blick==="zimmer")A.go("#/start");return;}
  if(HX.blick==="zimmer"&&(e.key==="ArrowRight"||e.key==="ArrowLeft"))nachbarZimmer(e.key==="ArrowRight"?1:-1);
},true);
var rT=null;
window.addEventListener("resize",function(){
  if(!HX.an||!buehne||rT)return;
  rT=requestAnimationFrame(function(){rT=null;if(!HX.an||!$("#hx"))return;
    /* Bildschirmtastatur: nur die Höhe ändert sich – das Haus bleibt stehen, sonst springt die Seite beim Tippen */
    var nurHoehe=window.innerWidth===HX.vw&&!breit(),tippt=/^(INPUT|TEXTAREA)$/.test((document.activeElement||{}).tagName||"");
    if(!(nurHoehe&&tippt)){HX.vh=window.innerHeight;HX.vw=window.innerWidth;HX.oben=messeOben();kameraSetzen(true);}
    passend();ruhen();});
});
window.addEventListener("scroll",ruhen,{passive:true});
document.addEventListener("visibilitychange",function(){ruhen();if(HX.an&&document.visibilityState==="visible"&&$("#hx"))stimmungSetzen();});
/* der Himmel zieht weiter, auch wenn die App offen bleibt */
setInterval(function(){if(HX.an&&document.visibilityState==="visible"&&$("#hx"))stimmungSetzen();},60000);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){if(HX.an&&$("#hx")){passend();if(HX.dach)kameraSetzen(true);}});

/* zurück zum bisherigen Design: alle Spuren am Dokument weg */
function weg(){
  if(!HX.an)return;HX.an=false;
  var d=document.documentElement;d.classList.remove("haus","hx-auto","hx-hoch","hx-ohne");d.removeAttribute("data-hxst");d.style.removeProperty("--hx-bh");
  buehne=bild=welt=null;HX.papier=null;HX.key=null;HX.erst=true;HX.kopf=null;HX.leiste=null;HX.lade={};HX.dach=false;HX.bau=null;
}
/* Zurück-Taste am Handy: erst das Dach zu */
function zurueck(){if(HX.an&&HX.dach){dachSchalten(false);return true;}return false;}
var HIMMEL={morgen:"#ffc9ad",tag:"#a5dbee",abend:"#f4946a",nacht:"#141b3d"};
return {zeichne:zeichne,weg:weg,zurueck:zurueck,zimmer:raumVonDok,HX:HX,
  nacht:function(){return himmel()==="nacht";},himmelfarbe:function(){return HIMMEL[himmel()];},
  /* Statusleiste: über dem Himmel nach der Tageszeit, über dem hochgeschobenen Papier nach Hell/Dunkel */
  leisteDunkel:function(){return document.documentElement.classList.contains("hx-hoch")?A.isDark():himmel()==="nacht";},
  /* für die Prüfwerkzeuge */
  test:{stimmung:stimmung,sonne:sonne,wetterArt:wetterArt,jahreszeit:jahreszeit,lies:lies,raumVonArt:raumVonArt,RAEUME:RAEUME,setze:function(o){Object.assign(HX,o);A.render();}}};
};
