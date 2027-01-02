"use strict";
(function(){
/* ======================================================================
   All-Home — Haushalts-Zentrale
   Verträge, Dokumente und Fristen eines Haushalts an einem Ort.
   Programm hier, Seite und Stile in index.html (seit 1.40.0). Design und Rahmen aus AllTrack.
   Backend: Supabase-Schema "butler" (Haushalte aus public wiederverwendet).
   ====================================================================== */

var APP_VERSION="1.41.1";

/* ---------- Anbindung ---------- */
var SB_URL="https://xiwibfscbfrglgfjadza.supabase.co";
var SB_KEY="sb_publishable_HwDaZdyk-HcYjBLcJvsVnQ_gHCAcprm";
var BUCKET="butler-documents";
var EDGE_EXTRACT="butler-extract";
var EDGE_TRANS="butler-translate";
var sb=window.supabase.createClient(SB_URL,SB_KEY,{
  auth:{persistSession:true,autoRefreshToken:true},
  db:{schema:"butler"}
});
/* Dieselbe Anmeldung, aber das public-Schema: dort liegen Haushalte und die
   Energiedaten von AllTrack, die All-Home nur spiegelt. */
var sbPub=sb.schema("public");

/* ---------- Festwerte ---------- */
var NEUES_RECHT_AB="2022-03-01";          /* Gesetz für faire Verbraucherverträge */
var INTERVALL={monatlich:1,vierteljaehrlich:3,halbjaehrlich:6,jaehrlich:12};
var INTERVALL_LABEL={monatlich:"monatlich",vierteljaehrlich:"vierteljährlich",halbjaehrlich:"halbjährlich",jaehrlich:"jährlich",einmalig:"einmalig"};
var DOCTYPE={
  vertrag:{label:"Vertrag",icon:"vertrag"},
  rechnung:{label:"Rechnung",icon:"beleg"},
  police:{label:"Police",icon:"dok_schild"},
  kuendigung:{label:"Kündigung",icon:"schere"},
  preisaenderung:{label:"Preisänderung",icon:"preisschild"},
  schreiben:{label:"Schreiben",icon:"brief"},
  fahrzeugschein:{label:"Fahrzeugschein",icon:"auto"},
  nebenkosten:{label:"Nebenkostenabrechnung",icon:"beleg_haus"},
  sonstiges:{label:"Dokument",icon:"doc"}
};
/* Welche Unterlagen gehören zu einem vollständigen Vertrag? (Dokumenten-Lücken) */
/* Erwartete Unterlagen je Vertragsart (1.24.0): Schlüssel = Dokumentart, Wert = Bezeichnung.
   Konten, Abos, Mitgliedschaften und Abgaben brauchen keine Pflicht-Unterlage. */
var SOLL_KEINE={girokonto:1,kreditkarte:1,depot:1,streaming_video:1,streaming_musik:1,presse:1,cloud:1,verein:1,autoclub:1,oepnv:1,
  kfz_steuer:1,rundfunk:1,grundsteuer:1,muell:1,schornsteinfeger:1,heizoel:1};
function sollDoks(c){
  var k=(c&&c.art)||"sonstiges";
  if(k==="fahrzeug")return {fahrzeugschein:"Fahrzeugschein"};
  if(SOLL_KEINE[k]||!hatFristen(k))return {};
  if(artInfo(k).g==="vers")return {police:"Police",rechnung:"Beitragsrechnung"};
  if(k==="miete"||k==="garage")return {vertrag:"Mietvertrag"};
  if(k==="strom"||k==="gas"||k==="fernwaerme")return {vertrag:"Vertrag",rechnung:"Jahresabrechnung"};
  if(k==="internet"||k==="mobilfunk")return {vertrag:"Vertrag",rechnung:"Letzte Rechnung"};
  return {vertrag:"Vertrag"};
}

/* ---------- Zustand ---------- */
var me=null;                 /* angemeldeter Benutzer */
var HOUSEHOLDS=[],HH=null;   /* Haushalte, aktiver Haushalt */
var SETUP=null;              /* butler.household_setup des aktiven Haushalts */
var CONTRACTS=[],DOCS=[],PERSONS=[];
var ENERGIE={};              /* aus AllTrack gespiegelt: {strom:{...},gas:{...},wasser:{...}} */
var PREFS={};                /* persönliche Einstellungen (Sprache, Modell, Vorschläge) */
var PREFS_DA=false;          /* sind sie vom Server gelesen? */
var booting=true;

/* ================= Sprache =================
   Schlüssel ist der deutsche Text selbst. Fehlt eine Übersetzung, erscheint das
   Original – die Oberfläche kann nie leer werden.
   Achtung: Keine Variable und kein Parameter darf "t" heißen, das überdeckt t(). */
var LANGS={de:{label:"Deutsch"},ru:{label:"Русский"}};
var curLang="de";
var T={ru:{
  "Papierkorb":"Корзина",
  "Gelöschtes der letzten 30 Tage":"Удалённое за последние 30 дней",
  "Der Papierkorb ist leer":"Корзина пуста",
  "Liegt noch 30 Tage im Papierkorb.":"Останется в корзине ещё 30 дней.",
  "Liegen noch 30 Tage im Papierkorb.":"Останутся в корзине ещё 30 дней.",
  "Liegt noch 30 Tage im Papierkorb. Zugeordnete Dokumente bleiben.":"Останется в корзине ещё 30 дней. Привязанные документы сохранятся.",
  "noch {0} Tag":"ещё {0} дн.",
  "noch {0} Tage":"ещё {0} дн.",
  "Zurückholen":"Восстановить",
  "Zurückgeholt":"Восстановлено",
  "Papierkorb leeren":"Очистить корзину",
  "Papierkorb leeren?":"Очистить корзину?",
  "„{0}“ endgültig löschen?":"Удалить «{0}» окончательно?",
  "{0} Eintrag wird endgültig gelöscht.":"Будет окончательно удалено: {0}.",
  "{0} Einträge werden endgültig gelöscht.":"Будет окончательно удалено: {0}.",
  "Endgültig gelöscht":"Удалено окончательно",
  "Ohne Betrag":"Без суммы",
  "Betrag fehlt":"Не указана сумма",
  "{0} Vertrag ohne Betrag":"Договоров без суммы: {0}",
  "{0} Verträge ohne Betrag":"Договоров без суммы: {0}",
  "Leere Arten, fehlende Unterlagen, Laufzeiten und Beträge.":"Пустые виды, недостающие документы, сроки и суммы.",
  "Haus-Design":"Дизайн «Дом»",
  "Das ganze Haus als Startseite":"Весь дом на главном экране",
  "Kleine Überraschungen":"Маленькие сюрпризы",
  "Katze, Lichterkette, Feuerwerk":"Кошка, гирлянда, фейерверк",
  "Noch einmal versuchen":"Попробовать ещё раз",
  "Das Haus-Design ließ sich nicht laden – hier ist das bisherige.":"Не удалось загрузить дизайн «Дом» – показан прежний.",
  "Im Haus-Design ist etwas schiefgelaufen – hier ist das bisherige.":"В дизайне «Дом» произошла ошибка – показан прежний.",
  "Haus":"Дом",
  "Zum Haus":"К дому",
  "Dach anheben: Kosten je Bereich, Notfallmappe und Archiv":"Поднять крышу: расходы по разделам, экстренная папка и архив",
  "Geld & Versicherungen":"Деньги и страховки",
  "Medien & Vereine":"Связь и клубы",
  "Auto & Mobilität":"Авто и транспорт",
  "Ausweise & Pflichten":"Документы и сборы",
  "In den Hausanschlussraum":"В техническую комнату",
  "Ins Arbeitszimmer":"В кабинет",
  "Ins Wohnzimmer":"В гостиную",
  "In die Garage":"В гараж",
  "Ins Bad":"В ванную",
  "In den Flur":"В прихожую",
  "Ansehen":"Открыть",
  "{0} weiterer Brief im Kasten":"Ещё писем в ящике: {0}",
  "{0} weitere Briefe im Kasten":"Ещё писем в ящике: {0}",
  "Briefkasten":"Почтовый ящик",
  "Vorheriger Brief":"Предыдущее письмо",
  "Nächster Brief":"Следующее письмо",
  "{0} Brief":"Писем: {0}",
  "{0} Briefe":"Писем: {0}",
  "überfällig":"просрочено",
  "nächste am {0}":"ближайший {0}",
  "Frist {0}":"Срок {0}",
  "Nächste Frist":"Ближайший срок",
  "Etwas anderes":"Другое",
  "Zuletzt":"Последнее",
  "Zähler in AllTrack":"Счётчики в AllTrack",
  "{0} Praxis":"Врачей: {0}",
  "{0} Praxen":"Врачей: {0}",
  "Arztkosten":"Расходы на врачей",
  "für die Steuer":"для налоговой",
  "noch nicht erfasst":"ещё не внесено",
  "Vergleich und Auswertung":"Сравнение и анализ",
  "Abrechnung hinzufügen":"Добавить расчёт",
  "Noch keine Beträge":"Сумм пока нет",
  "Liegt im Ordner":"Лежит в папке",
  "{0} im Monat":"{0} в месяц",
  "{0} zu erledigen":"дел: {0}",

/* ---- 1.17.2 ---- */

/* ---- 1.17.1 ---- */
  "Der Vertrag ist gespeichert, das Dokument ließ sich aber nicht verknüpfen.":"Договор сохранён, но документ не удалось привязать.",

/* ---- 1.17.0 Gesamtprüfung ---- */
  "Diese Ansicht ließ sich nicht aufbauen. Deine Daten sind nicht betroffen.":"Не удалось открыть этот раздел. Ваши данные не затронуты.",
  "Neu laden":"Обновить",
  "Bitte einen Wert zwischen 0 und {0} eingeben.":"Введите значение от 0 до {0}.",

/* ---- 1.16.0 Dokumente schneller ---- */
  "Dokument ansehen":"Посмотреть документ",
  "Zuletzt abgelegt":"Недавно добавленные",
  "Alle Dokumente":"Все документы",
/* ---- 1.15.0 KI ---- */
/* ---- 1.13.0 Android-App ---- */
  "Android-App":"Приложение для Android",
  "für Android-Handys":"для телефонов Android",
  "Download-Link":"Ссылка для загрузки",
  "Herunterladen":"Скачать",
  "Als PDF herunterladen":"Скачать как PDF",
  "Herunterladen fehlgeschlagen":"Не удалось скачать",
  "Seite {0} konnte nicht geladen werden.":"Не удалось загрузить страницу {0}.",
  "Seite {0} lässt sich nicht umwandeln.":"Страницу {0} не удаётся преобразовать.",
  "Link teilen":"Поделиться ссылкой",
  "Link kopieren":"Скопировать ссылку",
  "All-Home für Android – herunterladen und installieren:":"All-Home для Android — скачать и установить:",
  "Eine Datei von einer anderen App":"Файл из другого приложения",
  "{0} Dateien von einer anderen App":"{0} файлов из другого приложения",
  "Verwerfen":"Отклонить",
  "Verworfen":"Отклонено",
  "App-Version":"Версия приложения",
  "Der Scanner läuft bereits.":"Сканер уже запущен.",
  "Der Scanner ließ sich nicht öffnen.":"Не удалось открыть сканер.",
  "Scanner nicht verfügbar.":"Сканер недоступен.",
  "Seite gibt es nicht.":"Такой страницы нет.",
  "Seite konnte nicht gelesen werden.":"Не удалось прочитать страницу.",
  "Seite konnte nicht gezeichnet werden.":"Не удалось отобразить страницу.",
  "Datei gibt es nicht.":"Такого файла нет.",
  "Die Datei konnte nicht gespeichert werden.":"Не удалось сохранить файл.",
  "Keine passende App gefunden.":"Подходящее приложение не найдено.",
  "Die Datei konnte nicht weitergegeben werden.":"Не удалось передать файл.",
  "Dieses PDF lässt sich nicht anzeigen (vielleicht mit Passwort geschützt).":"Этот PDF нельзя показать (возможно, он защищён паролем).",
  "Ungültige Update-Angabe.":"Неверные данные обновления.",
  "Die Prüfsumme des Updates stimmt nicht.":"Контрольная сумма обновления не совпадает.",
  "Update fehlgeschlagen.":"Обновление не удалось.",
  "Das Update ist nicht mehr da – bitte erneut tippen.":"Обновление пропало — нажми ещё раз.",
  "Der Android-Installer wurde nicht gefunden.":"Установщик Android не найден.",
  "Der Download wurde zu oft umgeleitet.":"Загрузку перенаправляли слишком часто.",
  "Der Download ist nicht verschlüsselt.":"Загрузка не зашифрована.",
  "Das Update ist zu groß.":"Обновление слишком большое.",
  "Die Datei ist keine gültige App.":"Файл не является приложением.",
  "Das Update gehört nicht zu All-Home.":"Обновление не относится к All-Home.",
  "Das Update ist nicht neuer als die installierte App.":"Обновление не новее установленного приложения.",
  "Das Update ist nicht mit dem Schlüssel von All-Home signiert.":"Обновление подписано не ключом All-Home.",
  "App":"Приложение",
  "App einrichten":"Настройка приложения",
  "Mit Fingerabdruck schützen":"Защитить отпечатком пальца",
  "Fingerabdruck, Gesicht oder Geräte-PIN":"Отпечаток, лицо или PIN-код устройства",
  "Erst eine Bildschirmsperre am Handy einrichten":"Сначала настрой блокировку экрана на телефоне",
  "Erst eine Bildschirmsperre am Handy einrichten.":"Сначала настрой блокировку экрана на телефоне.",
  "Erinnerungen":"Напоминания",
  "Fristen und Termine · 30 und 7 Tage vorher, am letzten Tag":"Сроки и даты · за 30 и 7 дней, в последний день",
  "Fristen und Termine · 30 und 7 Tage vorher, am letzten Tag · 9 Uhr":"Сроки и даты · за 30 и 7 дней, в последний день · 9:00",
  "App-Sperre":"Блокировка приложения",
  "Fingerabdruck, Gesicht oder Geräte-PIN · nach 5 Minuten im Hintergrund":"Отпечаток, лицо или PIN-код · через 5 минут в фоне",
  "Bildschirmschutz":"Защита экрана",
  "Keine Screenshots, keine Vorschau in der App-Übersicht":"Без скриншотов и без превью в списке приложений",
  "Version":"Версия",
  "Auf {0} aktualisieren":"Обновить до {0}",
  "Version {0}":"Версия {0}",
  "App-Sperre an":"Блокировка включена",
  "App-Sperre aus":"Блокировка выключена",
  "Bildschirmschutz an":"Защита экрана включена",
  "Bildschirmschutz aus":"Защита экрана выключена",
  "Neue App-Version":"Новая версия приложения",
  "{0} statt {1}":"{0} вместо {1}",
  "Lädt …":"Загрузка …",
  "App-Update nötig":"Нужно обновить приложение",
  "Diese Version ({0}) wird nicht mehr unterstützt.":"Эта версия ({0}) больше не поддерживается.",
  "Ohne die Erlaubnis „Apps installieren“ geht es nicht – bitte erneut tippen und erlauben.":"Без разрешения «Установка приложений» не получится — нажми ещё раз и разреши.",
  "Öffnen mit":"Открыть с помощью",
  "Teilen":"Поделиться",
  "Seite öffnen mit …":"Открыть страницу с помощью …",
  "Datei konnte nicht gelesen werden.":"Не удалось прочитать файл.",
  "Scanner wird geöffnet …":"Открывается сканер …",
  "Seite {0} von {1} wird übernommen …":"Страница {0} из {1} переносится …",
  "Seite wird übernommen …":"Страница переносится …",
  "Google-Scanner nicht verfügbar – es geht mit dem eigenen weiter.":"Сканер Google недоступен — продолжаем со встроенным.",
  "{0} Seite ließ sich nicht übernehmen.":"{0} страницу не удалось перенести.",
  "{0} Seiten ließen sich nicht übernehmen.":"{0} страниц не удалось перенести.",
  "Benachrichtigungen sind für All-Home ausgeschaltet (Android-Einstellungen).":"Уведомления для All-Home выключены (настройки Android).",
  "Erinnerungen an":"Напоминания включены",
  "Erinnerungen aus":"Напоминания выключены",
  "in {0} Tag":"через {0} день",
  "{0}: heute letzter Kündigungstag":"{0}: сегодня последний день для расторжения",
  "{0}: Kündigungsfrist {1}":"{0}: срок расторжения {1}",
  "{0}: Sonderkündigung prüfen":"{0}: проверить досрочное расторжение",
  "{0}: Einwände bis {1}":"{0}: возражения до {1}",
  "Fristen und Termine":"Сроки и даты",
  "Preiserhöhung":"Повышение цены",

/* ---- 1.11.0 Zeit ---- */
  "Die Analyse hat zu lange gedauert. Bitte „Gründlich“ wählen oder später erneut versuchen.":"Анализ занял слишком много времени. Выбери «Тщательно» или попробуй позже.",


/* ---- 1.11.0 NK-Analyse ---- */
  "{0} Fehler":"Ошибок: {0}",
  "{0} KI-Abweisung":"{0} отказ ИИ",
  "{0} KI-Abweisungen":"Отказов ИИ: {0}",
  "{0} Konto":"{0} учётная запись",
  "{0} Konten":"Учётных записей: {0}",
  "{0} Aufruf":"{0} запрос",
  "{0} Aufrufe":"Запросов: {0}",
  "{0} ohne Ergebnis":"{0} без результата",
  "{0} Haushalt":"{0} домохозяйство",
  "{0} Haushalte":"Домохозяйств: {0}",
  "Nebenkosten-Analyse":"Анализ коммунальных расходов",
  "Bericht über alle Jahre: Entwicklung, Kostentreiber, Prüfpunkte mit Betrag, Prognose – mit Rückfragen.":"Отчёт за все годы: динамика, причины роста, пункты для проверки с суммой, прогноз – с уточняющими вопросами.",
  "Analyse starten":"Начать анализ",
  "Neue Daten seit dem letzten Bericht":"Новые данные после последнего отчёта",
  "Aktualisieren":"Обновить",
  "Bericht öffnen":"Открыть отчёт",
  "Noch keine Abrechnung mit Werten.":"Пока нет расчёта с данными.",
  "Daten werden zusammengestellt …":"Данные собираются …",
  "Laden fehlgeschlagen":"Не удалось загрузить",
  "Dokumente mit Text":"Документы с текстом",
  "Einmal abschreiben":"Распознать текст один раз",
  "Gedächtnis":"Память",
  "Das KI-Budget reicht heute nicht mehr":"Бюджета ИИ на сегодня не хватает",
  "Datei zu groß zum Abschreiben.":"Файл слишком большой для распознавания текста.",
  "Dokument {0} von {1} wird abgeschrieben …":"Распознаётся документ {0} из {1} …",
  "Die KI analysiert alle Jahre … (30–120 Sek.)":"ИИ анализирует все годы … (30–120 сек.)",
  "Bericht erstellt":"Отчёт создан",
  "Analyse fehlgeschlagen":"Анализ не удался",
  "nur eingeschränkt vergleichbar (Teilzeitraum)":"сравнимо лишь частично (неполный период)",
  "Im Dokument gefunden":"Найдено в документе",
  "nicht im Text gefunden":"не найдено в тексте",
  "Noch kein Bericht":"Отчёта пока нет",
  "Übersetzen":"Перевести",
  "Neue Daten seit diesem Bericht":"Новые данные после этого отчёта",
  "Älterer Bericht":"Более старый отчёт",
  "Zum neuesten":"К последнему",
  "Möglicher Betrag zu deinen Gunsten: bis zu {0}":"Возможная сумма в твою пользу: до {0}",
  "Seit dem letzten Bericht":"С последнего отчёта",
  "Kostenentwicklung":"Динамика расходов",
  "Kostentreiber":"Причины роста расходов",
  "Prüfpunkte":"Пункты для проверки",
  "Keine Auffälligkeiten.":"Ничего необычного.",
  "Prognose":"Прогноз",
  "Erwartete Kosten":"Ожидаемые расходы",
  "unsicher":"неточно",
  "Passende Vorauszahlung":"Подходящий аванс",
  "Nächste Schritte":"Следующие шаги",
  "Rückfragen":"Уточняющие вопросы",
  "Rückfrage löschen":"Удалить вопрос",
  "mit Recherche":"с поиском в интернете",
  "z. B. Warum ist die Heizung so gestiegen? · Schreib mir einen Widerspruch":"напр. Почему так выросло отопление? · Напиши возражение",
  "Rückfrage":"Вопрос",
  "mit Internet-Recherche":"с поиском в интернете",
  "Fragen":"Спросить",
  "Was der Bot weiß":"Что знает бот",
  "von der KI":"от ИИ",
  "Eintrag löschen":"Удалить запись",
  "Noch nichts gemerkt.":"Пока ничего не запомнено.",
  "Merk dir: …":"Запомни: …",
  "Merk dir":"Запомни",
  "Merken":"Запомнить",
  "Alle Berichte":"Все отчёты",
  "Bericht löschen":"Удалить отчёт",
  "Die KI recherchiert und antwortet … (20–90 Sek.)":"ИИ ищет и отвечает … (20–90 сек.)",
  "Die KI antwortet … (10–40 Sek.)":"ИИ отвечает … (10–40 сек.)",
  "Rückfrage fehlgeschlagen":"Вопрос не удался",
  "Gemerkt":"Запомнено",
  "Übersetzen fehlgeschlagen":"Не удалось перевести",
  "Diesen Bericht samt Rückfragen löschen?":"Удалить этот отчёт вместе с вопросами?",
  "Diese Rückfrage löschen?":"Удалить этот вопрос?",
  "Diesen Eintrag aus dem Gedächtnis löschen?":"Удалить эту запись из памяти?",
  "Unauffällig":"Без замечаний",
  "Handeln":"Действовать",
  "sicher":"точно",
  "wahrscheinlich":"вероятно",
  "prüfen":"проверить",
  "Erledigt":"Выполнено",
  "Weiterhin offen":"Всё ещё открыто",


/* ---- 1.10.0 Zentrale ---- */
  "KI-Monatsbudget ausgeschöpft":"Месячный бюджет ИИ исчерпан",
  "KI-Monatsbudget zu {0} % verbraucht":"Месячный бюджет ИИ израсходован на {0} %",
  "KI-Tagesbudget ausgeschöpft":"Дневной бюджет ИИ исчерпан",
  "KI-Tagesbudget zu {0} % verbraucht":"Дневной бюджет ИИ израсходован на {0} %",
  "Nur heute +{0} $":"Только сегодня +{0} $",
  "KI-Budget nur für heute um {0} $ erhöhen?":"Увеличить бюджет ИИ только на сегодня на {0} $?",
  "Heute jetzt {0}":"Сегодня теперь {0}",
  "Erhöhen fehlgeschlagen":"Не удалось увеличить",
  "Zentrale":"Центр управления",
  "KI heute {0} von {1}":"ИИ сегодня {0} из {1}",
  "Konten, KI-Budget, Ereignisse":"Учётные записи, бюджет ИИ, события",


/* ---- 1.9.9 KI gesperrt ---- */
  "noch nicht ausgelesen":"ещё не распознано",
  "KI gerade nicht verfügbar":"ИИ сейчас недоступен",
  "Das KI-Guthaben ist aufgebraucht.":"Баланс ИИ исчерпан.",
  "Die Dokumente hängen an der Abrechnung.":"Документы прикреплены к расчёту.",
  "Das Dokument ist abgelegt und wartet unter „Noch nicht erfasst“.":"Документ сохранён и ждёт в разделе «Ещё не внесено».",
  "Später auslesen":"Распознать позже",
  "laut Dokument {0} – gibt es schon, bitte prüfen":"по документу {0} – уже есть, проверьте",
  "Zeitraum korrigiert: {0} → {1}":"Период исправлен: {0} → {1}",
  "Abrechnung {0} von {1} wird gelesen …":"Читается расчёт {0} из {1} …",
  "noch ohne Positionen":"ещё без позиций",
  "auslesen":"распознать",


/* ---- 1.9.8 Heatmap ---- */
  "Trennen":"Разделить",
  "{0} Jahr":"{0} год",
  "{0} Jahre":"Лет: {0}",
  "Anzahl Jahre":"Количество лет",
  "Δ Vorjahr":"Δ к прошлому году",
  "Höhe":"Сумма",
  "Farbe":"Цвет",
  "€ / Jahr":"€ / год",
  "€ / m²":"€ / м²",
  "Werte":"Значения",
  "Anstieg":"Рост",
  "Sortierung":"Сортировка",
  "Vermutlich dieselbe Position":"Вероятно, та же позиция",
  "Zusammenfassen":"Объединить",
  "Nein":"Нет",
  "Positionen zusammenfassen":"Объединить позиции",
  "{0} zusammenfassen":"Объединить: {0}",
  "Verlauf":"Динамика",
  "Vorjahr":"прошлый год",
  "Δ seit {0}":"Δ с {0}",
  "Anteil":"Доля",
  "Vorauszahlungen":"Авансовые платежи",
  "Nachzahlung / Guthaben":"Доплата / переплата",
  "€ je m² · Monat (Schnitt {0})":"€ за м² · месяц (в среднем {0})",
  "Rot: teurer als im Vorjahr · Grün: günstiger":"Красный: дороже, чем в прошлом году · Зелёный: дешевле",
  "Je kräftiger, desto teurer":"Чем насыщеннее, тем дороже",
  "€ je m² und Monat":"€ за м² в месяц",
  "€ im Jahr":"€ в год",
  "neu in diesem Jahr":"новое в этом году",
  "nicht vergleichbar (Teilzeitraum)":"несопоставимо (неполный период)",
  "Auf 12 Monate":"За 12 месяцев",
  "Gegenüber Vorjahr":"По сравнению с прошлым годом",
  "Wie auf der Abrechnung":"Как в расчёте",
  "Abrechnung {0} öffnen":"Открыть расчёт {0}",
  "Zusammengefasst als „{0}“":"Объединено как «{0}»",
  "Getrennt":"Разделено",


/* ---- 1.9.7 Umzug ---- */
  "„{0}“ gibt es im Ziel schon als eigenen Vertrag – bitte prüfen.":"«{0}» уже есть в целевом хозяйстве отдельным договором — проверьте, пожалуйста.",
  "Nebenkosten {0}: Summen weichen ab ({1} hier, {2} im Ziel) – die Werte im Ziel bleiben.":"Коммунальные платежи {0}: суммы расходятся ({1} здесь, {2} в цели) — значения в цели сохраняются.",
  "{0} von {1} wird verschoben …":"Перемещается {0} из {1} …",
  "im Ziel angelegt":"создан(а) в цели",
  "verschoben":"перемещено",
  "mit dem gleichen Vertrag im Ziel zusammengeführt":"объединено с таким же договором в цели",
  "an die vorhandene Abrechnung im Ziel angehängt – Werte unverändert":"добавлено к имеющемуся расчёту в цели — значения не изменены",
  "lag schon im Ziel – zusammengeführt":"уже было в цели — объединено",
  "verschoben → {0}":"перемещено → {0}",
  "verschoben · ohne Vertrag":"перемещено · без договора",
  "mit den Verträgen bzw. Abrechnungen umgezogen":"перемещены вместе с договорами или расчётами",
  "Vertragsarten im Ziel angehakt":"Виды договоров отмечены в цели",
  "Hinweis":"Примечание",
  "Nur Admins eines Haushalts können daraus verschieben.":"Перемещать из хозяйства могут только его администраторы.",
  "Im Ziel-Haushalt fehlt die Berechtigung.":"Нет прав в целевом хозяйстве.",
  "{0} von {1} wird zurückgeschoben …":"Возвращается {0} из {1} …",
  "Bitte zuerst das Ziel wählen.":"Сначала выберите цель.",
  "Bitte etwas auswählen.":"Выберите что-нибудь.",
  "Ziel wird geprüft …":"Проверяется цель …",
  "Ziel konnte nicht geladen werden":"Не удалось загрузить цель",
  "{0} wird mit dem gleichen Vertrag im Ziel zusammengeführt":"{0} будет объединён с таким же договором в цели",
  "{0} werden mit den gleichen Verträgen im Ziel zusammengeführt":"Будут объединены с такими же договорами в цели: {0}",
  "{0} Arztdokument":"{0} медицинский документ",
  "{0} Arztdokumente":"Медицинских документов: {0}",
  "{0} Nebenkostenabrechnung":"{0} расчёт коммунальных платежей",
  "{0} Nebenkostenabrechnungen":"Расчётов коммунальных платежей: {0}",
  "{0} kommt an die vorhandene Abrechnung":"{0} будет добавлен к имеющемуся расчёту",
  "{0} kommen an vorhandene Abrechnungen":"Будут добавлены к имеющимся расчётам: {0}",
  "{0} Datei liegt schon im Ziel":"{0} файл уже есть в цели",
  "{0} Dateien liegen schon im Ziel":"Файлов уже в цели: {0}",
  "werden zusammengeführt":"будут объединены",
  "{0} Person wird im Ziel angelegt":"{0} человек будет создан в цели",
  "{0} Personen werden im Ziel angelegt":"Людей будет создано в цели: {0}",
  "Nach „{0}“ verschieben?":"Переместить в «{0}»?",
  "Jetzt verschieben":"Переместить",
  "Wird verschoben …":"Перемещается …",
  "Umzug":"Перемещение",
  "Nach „{0}“ verschoben":"Перемещено в «{0}»",
  "Zu „{0}“ wechseln":"Перейти в «{0}»",
  "Rückgängig":"Отменить",
  "Wird zurückgeschoben …":"Возвращается …",
  "{0} Eintrag konnte nicht zurückgeschoben werden.":"{0} запись не удалось вернуть.",
  "{0} Einträge konnten nicht zurückgeschoben werden.":"Не удалось вернуть записей: {0}.",
  "kommt mit":"переносится вместе",
  "ohne Vertrag":"без договора",
  "Hier gibt es nichts zu verschieben.":"Здесь нечего перемещать.",
  "In anderen Haushalt verschieben":"Переместить в другое хозяйство",
  "Dafür brauchst du einen zweiten Haushalt.":"Для этого нужно второе хозяйство.",
  "Nur Admins von „{0}“ können daraus verschieben.":"Перемещать из «{0}» могут только его администраторы.",
  "Aus „{0}“":"Из «{0}»",
  "Ziel-Haushalt":"Целевое хозяйство",
  "Ziel wählen …":"Выберите цель …",
  "{0} Eintrag verschieben":"Переместить {0} запись",
  "{0} Einträge verschieben":"Переместить записи: {0}",
  "Einträge antippen":"Отметьте записи",
  "Kommt mit dem Mietvertrag mit.":"Переносится вместе с договором аренды.",
  "Kommt mit dem Vertrag bzw. der Abrechnung mit.":"Переносится вместе с договором или расчётом.",
  "Verträge, Dokumente, Nebenkosten":"Договоры, документы, коммунальные платежи",
  "In anderen Haushalt":"В другое хозяйство",


/* ---- 1.9.6 Fach ---- */
  "Fach":"Специальность",


/* ---- 1.9.6 Gesundheit ---- */
  "Untersuchung":"Обследование",
  "Diagnose":"Диагноз",
  "Eingriff / OP":"Вмешательство / операция",
  "Bildgebung":"Визуализация (снимки)",
  "Krankschreibung":"Больничный лист",
  "Termin":"Приём",
  "Folgetermin":"Следующий приём",
  "Medikament":"Лекарство",
  "Laborwert":"Анализ",
  "Leistung":"Услуга",
  "im Text des Dokuments":"в тексте документа",
  "Ohne Arztangabe":"Без указания врача",
  "Referenz {0}":"Норма {0}",
  "auffällig":"отклонение",
  "Keine Einträge für diese Auswahl.":"Нет записей для этого выбора.",
  "{0} Eintrag":"{0} запись",
  "{0} Einträge":"Записей: {0}",
  "Zeitleiste":"Хронология",
  "Ärzte":"Врачи",
  "Ereignisse":"События",
  "Alle Ereignisse":"Все события",
  "Diagnosen":"Диагнозы",
  "Medikamente":"Лекарства",
  "{0} Dokument noch nicht voll durchsuchbar":"{0} документ ещё не полностью доступен для поиска",
  "{0} Dokumente noch nicht voll durchsuchbar":"Документов, ещё не полностью доступных для поиска: {0}",
  "Diagnosen, Ereignisse und Volltext nachholen (KI).":"Дополнить диагнозы, события и полный текст (ИИ).",
  "Arzt, Diagnose, Leistung …":"Врач, диагноз, услуга …",
  "Gesundheit durchsuchen":"Поиск по здоровью",
  "Diagnosen und Ereignisse noch nicht ausgelesen":"Диагнозы и события ещё не считаны",
  "Leistungen":"Услуги",
  "Medizinische Angaben":"Медицинские сведения",
  "Dokumente werden vorbereitet …":"Документы подготавливаются …",
  "Dokument {0} von {1} wird erschlossen …":"Обрабатывается документ {0} из {1} …",


/* ---- 1.9.5 Vertrag aus Dokumenten ---- */
  "Ergänzt: {0}":"Дополнено: {0}",
  "Dokument zugeordnet":"Документ привязан",
  "{0} Dokumente zugeordnet":"Документов привязано: {0}",
  "{0} · ergänzt: {1}":"{0} · дополнено: {1}",
  "Nichts zu ergänzen":"Нечего дополнять",
  "Analyse nachgeholt":"Анализ выполнен",
  "seit {0}":"с {0}",
  "{0} Angabe aus den Dokumenten":"{0} сведение из документов",
  "{0} Angaben aus den Dokumenten":"Сведений из документов: {0}",


/* ---- 1.9.4 Nebenkosten automatisch ---- */
  "keine Positionen erkannt":"позиции не распознаны",
  "Zugeordnet: Nebenkosten {0}":"Отнесено: коммунальные платежи {0}",
  "Automatisch erfassen":"Внести автоматически",
  "Alle {0} automatisch erfassen":"Внести все ({0}) автоматически",
  "{0} Nebenkostenabrechnung noch nicht erfasst":"{0} расчёт коммунальных платежей ещё не внесён",
  "{0} Nebenkostenabrechnungen noch nicht erfasst":"Расчётов коммунальных платежей ещё не внесено: {0}",


/* ---- 1.9.4 Nebenkosten-Upload ---- */
  "„{0}“: nur PDF oder Foto.":"«{0}»: только PDF или фото.",
  "„{0}“ ist größer als 12 MB.":"«{0}» больше 12 МБ.",
  "Zusammen zu groß für einen Durchgang (höchstens etwa 14 MB) – bitte aufteilen.":"Вместе слишком большие для одного прохода (не более ок. 14 МБ) — разделите, пожалуйста.",
  "doppelt ausgewählt":"выбран дважды",
  "schon in dieser Abrechnung":"уже в этом расчёте",
  "schon in Abrechnung {0}":"уже в расчёте {0}",
  "schon vorhanden":"уже есть",
  "{0} Datei":"{0} файл",
  "{0} Dateien":"Файлов: {0}",
  "Eine Abrechnung":"Один расчёт",
  "Teile derselben Abrechnung, z. B. Heizkosten und Anlagen":"Части одного расчёта, напр. отопление и приложения",
  "Mehrere Jahre":"Несколько лет",
  "Jede Datei einzeln lesen und dem Zeitraum zuordnen":"Считать каждый файл отдельно и отнести к периоду",
  "Dateien werden vorbereitet …":"Файлы подготавливаются …",
  "Übersprungen: {0}":"Пропущено: {0}",
  "Datei {0} von {1} wird gelesen …":"Считывается файл {0} из {1} …",
  "{0}: {1} Dateien werden gemeinsam gelesen …":"{0}: файлы ({1}) считываются вместе …",
  "gemeinsam nicht lesbar – bitte prüfen":"вместе не считались — проверьте, пожалуйста",
  "Abrechnungen werden angelegt …":"Расчёты создаются …",
  "an die vorhandene Abrechnung angehängt – Werte unverändert":"добавлено к имеющемуся расчёту — значения не изменены",
  "Zeitraum nicht erkannt":"Период не распознан",
  "Nebenkosten eingelesen":"Коммунальные расчёты считаны",
  "öffnen":"открыть",
  "erfassen":"внести",
  "Noch nicht erfasst":"Ещё не внесено",
  "Höchstens {0} Dateien je Abrechnung.":"Не более {0} файлов на расчёт.",
  "Höchstens {0} Dateien auf einmal.":"Не более {0} файлов за раз.",


/* ---- 1.9.2b ---- */
  "Neuer Vertrag: {0}":"Новый договор: {0}",
  "aus diesen Dokumenten":"из этих документов",
  "{0} Dokumente zuordnen":"Привязать документы: {0}",
  "passt":"подходит",
  "Anders zuordnen":"Привязать иначе",
  "Ein Vorschlag zum Zuordnen liegt bereit.":"Есть предложение по привязке.",
  "{0} Vorschläge zum Zuordnen liegen bereit.":"Предложений по привязке: {0}.",


/* ---- 1.9.2 ---- */
  "Neuer Eintrag: {0}":"Новая запись: {0}",
  "aus diesem Dokument":"из этого документа",
  "Vorhandene Einträge":"Существующие записи",


/* ---- 1.9.0: Freigabe ---- */
  "Registrierungen":"Регистрации",
  "Wartet auf Freigabe":"Ожидают подтверждения",
  "Freigeben":"Подтвердить",
  "Ablehnen":"Отклонить",
  "Superadmin":"Суперадмин",
  "nie angemeldet":"ни разу не входил(а)",
  "Freigeben fehlgeschlagen":"Не удалось подтвердить",
  "Registrierung abgelehnt, Konto gelöscht":"Регистрация отклонена, аккаунт удалён",
  "Ablehnen fehlgeschlagen":"Не удалось отклонить",
  "Senden fehlgeschlagen":"Не удалось отправить",
  "{0} Registrierung wartet auf Freigabe":"{0} регистрация ожидает подтверждения",
  "{0} Registrierungen warten auf Freigabe":"{0} регистрации ожидают подтверждения",


/* ---- 1.8.5: Nebenkosten-Prüfung ---- */
  "Wohnfläche prüfen":"Проверьте жилую площадь",
  "{0} m² sind für eine Wohnung ungewöhnlich – steht hier vielleicht die Fläche des ganzen Hauses?":"{0} м² — необычно для квартиры. Возможно, указана площадь всего дома?",
  "Personenzahl prüfen":"Проверьте число жильцов",
  "{0} Personen sind für eine Wohnung ungewöhnlich – steht hier vielleicht die Zahl des ganzen Hauses?":"{0} чел. — необычно для квартиры. Возможно, указано число жильцов всего дома?",
  "Zeitraum endet in der Zukunft":"Период заканчивается в будущем",
  "Eingetragen ist der {0} – bitte die Daten prüfen.":"Указано {0} — проверьте даты.",
  "Erhalten vor Ende des Zeitraums?":"Получено до окончания периода?",
  "Als Zugang steht der {0}, der Zeitraum endet aber erst am {1}.":"Дата получения {0}, но период заканчивается только {1}.",
  "Datum prüfen":"Проверьте дату",
  "Die Abrechnung ist vom {0}, erhalten am {1} – das passt nicht zusammen.":"Расчёт датирован {0}, получен {1} — это не сходится.",
  "Anteil größer als die Hauskosten":"Доля больше расходов всего дома",
  "Bei {0} ist dein Anteil höher als die Kosten des ganzen Hauses – vermutlich ein Lese- oder Rechenfehler.":"По позиции {0} ваша доля больше расходов всего дома — вероятно, ошибка чтения или расчёта.",
  "Arbeitskosten größer als die Position":"Расходы на работы больше суммы позиции",
  "Bei {0} sind die Arbeitskosten (§ 35a) höher als der Betrag selbst.":"По позиции {0} расходы на работы (§ 35a) больше самой суммы.",
  "Heizkosten weichen ab":"Расходы на отопление не совпадают",
  "Im Heizungsteil stehen {0}, die Heizungs-Positionen ergeben {1}. Eines davon stimmt nicht – bitte mit dem Papier vergleichen.":"В разделе отопления указано {0}, позиции отопления дают {1}. Что-то из этого неверно — сверьте с бумагой.",
  "Das Nebenkostenprivileg ist entfallen. Gebühren für den TV-Empfang (Kabelanschluss, Sammelvertrag) darf der Vermieter für die Zeit ab Juli 2024 nicht mehr berechnen – nur noch Betriebsstrom und Wartung der Anlage.":"Привилегия на включение в коммунальные платежи отменена (Nebenkostenprivileg). Плату за приём ТВ (кабельное подключение, коллективный договор) арендодатель не вправе начислять с июля 2024 — только электроэнергию и обслуживание установки.",
  "Antennenkosten prüfen":"Проверьте расходы на антенну",
  "Seit Juli 2024 sind nur noch Betriebsstrom und Wartung der Antennenanlage umlagefähig, keine Gebühren für den TV-Empfang. Lass dir aufschlüsseln, was hier enthalten ist.":"С июля 2024 переносить на жильцов можно только электроэнергию и обслуживание антенны, но не плату за приём ТВ. Попросите расшифровку этой суммы.",
  "Glasfaser-Entgelt über 60 € im Jahr":"Плата за оптоволокно больше 60 € в год",
  "Für die Bereitstellung eines Glasfasernetzes dürfen höchstens 60 € je Wohnung und Jahr umgelegt werden – hier sind es {0} (auf 12 Monate gerechnet).":"За предоставление оптоволоконной сети можно переносить не более 60 € на квартиру в год — здесь {0} (в пересчёте на 12 месяцев).",
  "Vorjahr nur Teilzeitraum":"Прошлый период неполный",


/* ---- 1.8.5: Knöpfe ---- */
  "Wieder offen":"Снова открыто",
  "Als bezahlt markiert":"Отмечено как оплаченное",


/* ---- 1.8.4: Personen-Bestätigung ---- */
  "Patient: {0}":"Пациент: {0}",
  "Wird angelegt …":"Создание …",


/* ---- 1.8.4: Personen nicht doppelt ---- */
  "„{0}“ zuordnen":"Назначить «{0}»",
  "„{0}“ gibt es schon.":"«{0}» уже есть.",


/* ---- Gesamtprüfung (1.8.2) d ---- */
  "Dich selbst nimmst du über „Haus verlassen“ heraus.":"Себя вы удаляете через «Покинуть дом».",


/* ---- Gesamtprüfung (1.8.2) c ---- */


/* ---- Gesamtprüfung (1.8.2) b ---- */
  "Verteilerschlüssel":"Ключ распределения",


/* ---- Gesamtprüfung (1.8.2) ---- */
  "Hausarzt":"Терапевт (Hausarzt)",
  "Zahnarzt":"Стоматолог",
  "Kieferorthopäde":"Ортодонт",
  "Augenarzt":"Офтальмолог",
  "Orthopäde":"Ортопед",
  "Hautarzt":"Дерматолог",
  "HNO-Arzt":"Отоларинголог (HNO)",
  "Frauenarzt":"Гинеколог",
  "Urologe":"Уролог",
  "Neurologe":"Невролог",
  "Kardiologe":"Кардиолог",
  "Radiologe":"Рентгенолог",
  "Kinderarzt":"Педиатр",
  "Psychotherapie":"Психотерапия",
  "Physiotherapie":"Физиотерапия",
  "Apotheke":"Аптека",
  "Labor":"Лаборатория",
  "Krankenhaus":"Больница",
  "Arztrechnung":"Счёт врача",
  "Befund":"Заключение (Befund)",
  "Rezept":"Рецепт",
  "Attest / AU":"Справка / больничный (AU)",
  "Laborwerte":"Анализы",
  "Überweisung":"Направление (Überweisung)",
  "Impfung":"Прививка",
  "Röntgen / Bild":"Рентген / снимок",
  "Arztbrief":"Выписка врача (Arztbrief)",
  "Kündigungsfristen":"Сроки расторжения",
  "Preiserhöhungen":"Повышения цен",
  "Pflichttermine":"Обязательные сроки",
  "HU/TÜV, Ausweise, Wartung.":"Техосмотр (HU/TÜV), документы, обслуживание.",
  "Doppelt versichert":"Двойная страховка",
  "Zwei Verträge derselben Art.":"Два договора одного вида.",
  "IBAN":"IBAN-номер",
  "{0} Dokument löschen":"Удалить документы: {0}",
  "{0} Dokumente löschen":"Удалить документы: {0}",


/* ---- Scanner (1.8.1) ---- */
  "Objektiv wechseln":"Сменить объектив",
  "Objektiv {0} von {1}":"Объектив {0} из {1}",


/* ---- Scanner (1.8.0) ---- */
  "Kein Rand zu sehen – Blatt auf dunklen Untergrund legen":"Края не видно – положи лист на тёмную поверхность",
  "Zu dunkel – mehr Licht":"Слишком темно – нужно больше света",
  "Zu dunkel – Licht oben rechts einschalten":"Слишком темно – включи свет справа вверху",
  "Ganzes Blatt ins Bild – etwas weiter weg":"Весь лист в кадр – чуть дальше",
  "Gerader von oben halten":"Держи ровнее, прямо сверху",
  "Näher heran":"Ближе",
  "Spiegelung – Handy etwas neigen":"Блик – слегка наклони телефон",
  "Ruhig halten":"Держи неподвижно",
  "Nicht bewegen – nimmt gleich auf":"Не двигай – сейчас снимет",
  "Erkannt – jetzt auslösen":"Лист найден – снимай",
  "Aufnahme …":"Съёмка …",
  "Seite {0} im Kasten – nächste Seite hinlegen":"Страница {0} готова – положи следующую",
  "Seite {0} im Kasten":"Страница {0} готова",
  "Seite {0} wirkt unscharf – ruhig halten, sie wird neu aufgenommen":"Страница {0} нечёткая – держи неподвижно, она будет переснята",
  "Seite {0} wirkt unscharf – unter „Seiten“ neu aufnehmen":"Страница {0} нечёткая – пересними её в просмотре страниц",
  "Diese Seite wirkt unscharf – „Neu aufnehmen“ hilft.":"Страница нечёткая – поможет «Переснять».",
  "Die Kamera ist für All-Home gesperrt":"Камера для All-Home заблокирована",
  "Erlaube sie in den Browser-Einstellungen (Schloss-Symbol neben der Adresse) und lade die Seite neu. Bis dahin geht es mit der Kamera-App oder vorhandenen Fotos.":"Разреши её в настройках браузера (значок замка рядом с адресом) и перезагрузи страницу. А пока можно снимать приложением камеры или выбрать готовые фото.",
  "Keine Kamera gefunden":"Камера не найдена",
  "Fotografiere mit der Kamera-App eines anderen Geräts oder wähle vorhandene Fotos – zugeschnitten und aufbereitet wird hier.":"Сними приложением камеры на другом устройстве или выбери готовые фото – обрезка и обработка будут здесь.",
  "Die Kamera startet nicht":"Камера не запускается",
  "Vielleicht nutzt gerade eine andere App die Kamera. Schließe sie und versuche es noch einmal – oder nimm die Kamera-App.":"Возможно, камеру сейчас использует другое приложение. Закрой его и попробуй ещё раз – или воспользуйся приложением камеры.",
  "Dieser Browser gibt die Kamera nicht frei":"Этот браузер не даёт доступа к камере",
  "Mit der Kamera-App oder vorhandenen Fotos geht es trotzdem – zugeschnitten und aufbereitet wird hier.":"С приложением камеры или готовыми фото всё равно получится – обрезка и обработка будут здесь.",
  "Liest jede Position der Abrechnung aus und macht den Text durchsuchbar.":"Считывает каждую позицию расчёта и делает текст доступным для поиска.",
  "Erkennt Praxis, Datum und Betrag und macht den Text durchsuchbar.":"Распознаёт врача, дату и сумму и делает текст доступным для поиска.",
  "Gleicht Preise, Fristen und Nummern mit dem Vertrag ab und macht den Text durchsuchbar.":"Сверяет цены, сроки и номера с договором и делает текст доступным для поиска.",


/* ---- Nebenkosten (1.7.0) Nachtrag ---- */


/* ---- Nebenkosten (1.7.0) ---- */
  "Nebenkosten-Vorauszahlung":"Аванс за коммунальные услуги",
  "Nebenkosten":"Коммунальные платежи",
  "zuletzt {0}":"последний {0}",
  "Sieht nach einer Nebenkostenabrechnung aus":"Похоже на расчёт коммунальных платежей",
  "Dann liest All-Home jede Position aus, vergleicht mit den Vorjahren und prüft Fristen und Heizkosten.":"Тогда All-Home считает каждую позицию, сравнит с прошлыми годами и проверит сроки и расходы на отопление.",
  "Als Nebenkostenabrechnung auswerten":"Проанализировать как расчёт коммунальных платежей",
  "Kommt zur Nebenkostenabrechnung {0}":"Будет добавлено к расчёту коммунальных платежей {0}",
  "Wird als Nebenkostenabrechnung ausgelesen":"Будет считано как расчёт коммунальных платежей",
  "Nebenkostenabrechnung":"Расчёт коммунальных платежей (Nebenkostenabrechnung)",
  "Abrechnung zu spät – Nachzahlung meist nicht fällig":"Расчёт пришёл поздно — доплата обычно не положена",
  "Sie kam am {0}, abrechnen musste der Vermieter bis {1} (§ 556 Abs. 3 BGB). Eine Nachforderung ist dann in der Regel ausgeschlossen, außer er hat die Verspätung nicht zu vertreten.":"Расчёт пришёл {0}, а арендодатель должен был выставить его до {1} (§ 556 Abs. 3 BGB). Требовать доплату он тогда, как правило, не может, если только задержка произошла не по его вине.",
  "Abrechnung kam verspätet":"Расчёт пришёл с опозданием",
  "Frist war der {0} – ein Guthaben steht dir trotzdem zu.":"Срок истёк {0} — переплата вам всё равно положена.",
  "Zeitraum länger als 12 Monate":"Период длиннее 12 месяцев",
  "{0} Tage abgerechnet – zulässig sind höchstens 12 Monate.":"Рассчитано дней: {0} — допустимо не более 12 месяцев.",
  "Einwände bis {0} möglich":"Возражения возможны до {0}",
  "Bis zum Ende des zwölften Monats nach Zugang kannst du der Abrechnung widersprechen und Belege einsehen.":"До конца двенадцатого месяца после получения вы можете оспорить расчёт и потребовать показать документы.",
  "Zugangsdatum fehlt":"Не указана дата получения",
  "Trag ein, wann die Abrechnung ankam – dann rechnet All-Home die Fristen.":"Укажите, когда пришёл расчёт, — тогда All-Home рассчитает сроки.",
  "Wohnfläche geändert":"Жилая площадь изменилась",
  "Vorher {0} m², jetzt {1} m² – das verschiebt alle flächenbezogenen Kosten.":"Было {0} м², теперь {1} м² — это меняет все расходы, распределяемые по площади.",
  "Verteilerschlüssel geändert: {0}":"Изменён ключ распределения: {0}",
  "Vorher „{0}“, jetzt „{1}“. Ein Wechsel ist nur in engen Grenzen erlaubt – lass dir den Grund nennen.":"Было «{0}», теперь «{1}». Менять ключ можно лишь в узких пределах — спросите о причине.",
  "Lücke zur vorigen Abrechnung":"Разрыв с предыдущим расчётом",
  "Die vorige endete am {0}, diese beginnt am {1}.":"Предыдущий закончился {0}, этот начинается {1}.",
  "Zeiträume überschneiden sich":"Периоды пересекаются",
  "Die vorige endete am {0}, diese beginnt schon am {1}.":"Предыдущий закончился {0}, а этот начинается уже {1}.",
  "Rechnung geht nicht auf":"Расчёт не сходится",
  "Kosten {0} − Vorauszahlungen {1} = {2}, auf der Abrechnung steht {3}. Vielleicht fehlt eine Position.":"Расходы {0} − авансы {1} = {2}, а в расчёте указано {3}. Возможно, не хватает позиции.",
  "Nicht umlagefähige Kosten":"Расходы, которые нельзя перекладывать на арендатора",
  "{0} – Verwaltung, Instandhaltung, Reparaturen, Rücklagen, Bankgebühren oder gemietete Rauchmelder dürfen Mietern nicht berechnet werden.":"{0} — управление, содержание, ремонт, резервный фонд, банковские сборы и аренда дымовых извещателей не могут выставляться арендаторам.",
  "Kabel-TV seit 1.7.2024 nicht mehr umlagefähig":"Кабельное ТВ с 1.7.2024 больше не перекладывается на арендатора",
  "Sonstige Betriebskosten":"Прочие эксплуатационные расходы",
  "Nur zulässig, wenn jede Kostenart im Mietvertrag ausdrücklich vereinbart ist (z. B. Dachrinnenreinigung, Rauchmelder-Wartung).":"Допустимы, только если каждый вид расходов прямо указан в договоре аренды (например, чистка водостоков, обслуживание дымовых извещателей).",
  "Verbrauchsanteil {0} %":"Доля по потреблению {0} %",
  "Die Heizkostenverordnung verlangt, dass 50 bis 70 % nach Verbrauch abgerechnet werden.":"Постановление о расходах на отопление (HeizkostenV) требует распределять по потреблению от 50 до 70 %.",
  "Heizkosten nicht nach Verbrauch abgerechnet":"Отопление рассчитано не по потреблению",
  "Dann darfst du deinen Heizkostenanteil um 15 % kürzen (§ 12 HeizkostenV).":"Тогда вы вправе уменьшить свою долю расходов на отопление на 15 % (§ 12 HeizkostenV).",
  "CO2-Kostenaufteilung fehlt":"Нет распределения расходов на CO2",
  "Seit 2023 muss der Vermieter den CO2-Anteil nach dem Stufenmodell ausweisen. Fehlt er, darfst du die Heizkosten um 3 % kürzen (§ 7 Abs. 4 CO2KostAufG).":"С 2023 года арендодатель обязан указывать долю CO2 по ступенчатой модели. Если её нет, вы вправе уменьшить расходы на отопление на 3 % (§ 7 Abs. 4 CO2KostAufG).",
  "CO2-Anteil passt nicht zur Stufe":"Доля CO2 не соответствует ступени",
  "Bei {0} kg CO2 je m² trägst du laut Gesetz {1} %, berechnet wurden {2} %.":"При {0} кг CO2 на м² по закону вы несёте {1} %, а выставлено {2} %.",
  "Monatliche Verbrauchsinfo fehlt":"Нет ежемесячной информации о потреблении",
  "Bei fernablesbaren Zählern muss der Vermieter monatlich über den Verbrauch informieren. Sonst darfst du um 3 % kürzen (§ 12 HeizkostenV).":"При дистанционно считываемых счётчиках арендодатель обязан ежемесячно сообщать о потреблении. Иначе вы вправе уменьшить сумму на 3 % (§ 12 HeizkostenV).",
  "{0} deutlich über dem Durchschnitt":"{0}: заметно выше среднего",
  "{0} je m² und Monat – im Schnitt sind es {1} (Betriebskostenspiegel {2}).":"{0} за м² в месяц — в среднем {1} (Betriebskostenspiegel {2}).",
  "Nebenkosten insgesamt sehr hoch":"Коммунальные платежи в целом очень высокие",
  "{0} je m² und Monat – selbst mit allen Kostenarten liegt der Schnitt bei {1}.":"{0} за м² в месяц — даже со всеми видами расходов среднее значение {1}.",
  "Wohnfläche fehlt":"Не указана жилая площадь",
  "Mit der Wohnfläche vergleicht All-Home deine Kosten mit dem Betriebskostenspiegel.":"Зная жилую площадь, All-Home сравнит ваши расходы со средними значениями (Betriebskostenspiegel).",
  "{0}: {1} gegenüber {2}":"{0}: {1} по сравнению с {2}",
  "Seit 2025 gilt die neue Grundsteuer – höhere Bescheide sind möglich. Lass dir den Bescheid zeigen.":"С 2025 года действует новый земельный налог — возможны более высокие уведомления. Попросите показать уведомление.",
  "Hochgerechnet auf 12 Monate {0} statt {1}. Belege einsehen und Grund erfragen.":"В пересчёте на 12 месяцев {0} вместо {1}. Проверьте документы и спросите о причине.",
  "Vorauszahlung auf {0} anheben?":"Повысить аванс до {0}?",
  "So deckt sie die Kosten dieses Zeitraums – statt {0} Nachzahlung im nächsten Jahr.":"Так он покроет расходы этого периода — вместо доплаты {0} в следующем году.",
  "Vorauszahlung senken möglich":"Аванс можно снизить",
  "{0} Guthaben – {1} im Monat würden die Kosten decken. Eine Senkung kannst du verlangen (§ 560 Abs. 4 BGB).":"Переплата {0} — {1} в месяц покрыли бы расходы. Вы можете потребовать снижения (§ 560 Abs. 4 BGB).",
  "Steuer: bis {0} Ermäßigung":"Налог: вычет до {0}",
  "20 % der Arbeitskosten aus Hausmeister, Reinigung, Garten, Winterdienst ({0}) und Wartung/Schornsteinfeger ({1}) zählen bei der Einkommensteuer (§ 35a EStG).":"20 % стоимости работ за дворника, уборку, сад, зимнюю уборку ({0}) и обслуживание/трубочиста ({1}) учитываются в подоходном налоге (§ 35a EStG).",
  "Keine Auffälligkeiten gefunden":"Замечаний нет",
  "Fristen, umlagefähige Posten, Heizkosten und Vergleichswerte sind unauffällig.":"Сроки, перекладываемые позиции, отопление и сравнительные значения в порядке.",
  "Noch keine Abrechnung":"Расчётов пока нет",
  "Lege jedes Jahr die Nebenkostenabrechnung ab – All-Home liest sie aus, vergleicht die Jahre und prüft Fristen, umlagefähige Posten und Heizkosten.":"Сохраняйте расчёт коммунальных платежей каждый год — All-Home считает его, сравнит годы и проверит сроки, перекладываемые позиции и отопление.",
  "Kosten {0}":"Расходы {0}",
  "ggü. Vorjahr":"к прошлому году",
  "Teilzeitraum":"Неполный период",
  "Je m² und Monat":"За м² в месяц",
  "Schnitt {0}":"Среднее {0}",
  "Guthaben":"Переплата",
  "Nachzahlung":"Доплата",
  "erledigt":"выполнено",
  "offen":"открыто",
  "Auffälligkeiten {0}":"Замечания {0}",
  "Entwicklung":"Динамика",
  "Kosten je Kategorie":"Расходы по категориям",
  "Abrechnungen":"Расчёты",
  "Abrechnung {0}":"Расчёт {0}",
  "Vergleichswerte: Betriebskostenspiegel des Deutschen Mieterbunds, Abrechnungsjahr {0}. Hinweise sind Anhaltspunkte, keine Rechtsberatung.":"Сравнительные значения: Betriebskostenspiegel Союза арендаторов Германии (Deutscher Mieterbund), расчётный год {0}. Подсказки служат ориентиром и не являются юридической консультацией.",
  "Seite scannen":"Сканировать страницу",
  "Abrechnung scannen":"Сканировать расчёт",
  "Kostentreiber {0} gegenüber {1}":"Что подорожало: {0} по сравнению с {1}",
  "Auf 12 Monate gerechnet.":"В пересчёте на 12 месяцев.",
  "Kosten je Zeitraum":"Расходы за период",
  "auf 12 Monate hochgerechnet":"в пересчёте на 12 месяцев",
  "Schnitt":"Среднее",
  "gestrichelt: Schnitt {0} (Mieterbund)":"пунктир: среднее {0} (Mieterbund)",
  "Kategorie":"Категория",
  "neu":"новое",
  "Nebenkosten {0}":"Коммунальные платежи {0}",
  "Vorauszahlungen {0}":"Авансы {0}",
  "Bezahlt":"Оплачено",
  "Erstattet":"Возвращено",
  "rückgängig":"отменить",
  "Als bezahlt markieren":"Отметить как оплаченное",
  "Als erstattet markieren":"Отметить как возвращённое",
  "Neue Vorauszahlung {0} im Monat":"Новый аванс {0} в месяц",
  "Im Mietvertrag stehen noch {0}.":"В договоре аренды пока указано {0}.",
  "Im Mietvertrag ist noch keine Vorauszahlung eingetragen.":"В договоре аренды аванс пока не указан.",
  "In den Mietvertrag übernehmen":"Перенести в договор аренды",
  "Prüfung":"Проверка",
  "Positionen":"Позиции",
  "Haus {0}":"Дом {0}",
  "Noch keine Positionen – über „Bearbeiten“ eintragen oder die Abrechnung auslesen lassen.":"Позиций пока нет — внесите их через «Изменить» или дайте считать расчёт.",
  "Heizung & Warmwasser":"Отопление и горячая вода",
  "Heizkosten":"Расходы на отопление",
  "Energie":"Энергия",
  "Verbrauch":"Потребление",
  "Warmwasser":"Горячая вода",
  "Nach Verbrauch":"По потреблению",
  "CO2-Aufteilung":"Распределение CO2",
  "Stufe {0}":"Ступень {0}",
  "dein Anteil {0} %":"ваша доля {0} %",
  "Monatliche Verbrauchsinfo":"Ежемесячная информация о потреблении",
  "erhalten":"получена",
  "nicht erhalten":"не получена",
  "Messdienst":"Служба учёта",
  "Steuer (§ 35a EStG)":"Налог (§ 35a EStG)",
  "Haushaltsnahe Dienstleistungen":"Бытовые услуги (haushaltsnahe Dienstleistungen)",
  "Handwerkerleistungen":"Работы мастеров (Handwerkerleistungen)",
  "Ermäßigung bis zu":"Вычет до",
  "Nicht jede Position weist den Arbeitskostenanteil aus – dann ist hier der volle Betrag angesetzt. Den genauen Anteil nennt der Vermieter auf Nachfrage.":"Не в каждой позиции указана доля стоимости работ — тогда здесь учтена полная сумма. Точную долю арендодатель сообщит по запросу.",
  "Zeitraum":"Период",
  "Abrechnung vom":"Расчёт от",
  "Erhalten am":"Получен",
  "Einwände bis":"Возражения до",
  "Abrechnungsfrist":"Срок расчёта",
  "Wohnfläche":"Жилая площадь",
  "Neue Vorauszahlung":"Новый аванс",
  "Noch kein Dokument – etwa die Heizkostenabrechnung des Messdienstes dazulegen.":"Документов пока нет — добавьте, например, расчёт отопления от службы учёта.",
  "Alle Dokumente neu auslesen":"Заново считать все документы",
  "Abrechnung löschen":"Удалить расчёт",
  "ohne Zuordnung":"без привязки",
  "nicht absetzbar":"не вычитается",
  "Haushaltsnahe Dienstleistung":"Бытовая услуга",
  "Handwerkerleistung":"Работа мастера",
  "ja":"да",
  "nein":"нет",
  "Abrechnung bearbeiten":"Изменить расчёт",
  "Von der KI gelesen – bitte prüfen":"Считано ИИ — пожалуйста, проверьте",
  "Gleich die Summen mit dem Papier vergleichen, dann speichern.":"Сравните суммы с бумажным расчётом, затем сохраните.",
  "Zeitraum von":"Период с",
  "bis":"по",
  "Mietvertrag":"Договор аренды",
  "Wohnfläche (m²)":"Жилая площадь (м²)",
  "Ergebnis":"Итог",
  "Vorauszahlungen im Zeitraum (€)":"Авансы за период (€)",
  "Nachzahlung (+) / Guthaben (−) (€)":"Доплата (+) / переплата (−) (€)",
  "Neue Vorauszahlung je Monat (€)":"Новый аванс в месяц (€)",
  "Bezeichnung wie auf der Abrechnung":"Название как в расчёте",
  "Position entfernen":"Удалить позицию",
  "Dein Anteil €":"Ваша доля €",
  "Hauskosten, Schlüssel, Steuer":"Расходы дома, ключ, налог",
  "Hauskosten gesamt €":"Расходы всего дома €",
  "Anteil wie gedruckt, z. B. 82,5 von 1.240 m²":"Доля как в расчёте, например 82,5 из 1.240 м²",
  "davon Arbeitskosten €":"из них стоимость работ €",
  "Position hinzufügen":"Добавить позицию",
  "Heizkosten (€)":"Расходы на отопление (€)",
  "aus den Positionen":"из позиций",
  "Einheit":"Единица",
  "Nach Verbrauch (%)":"По потреблению (%)",
  "Warmwasser (m³)":"Горячая вода (м³)",
  "Nach Verbrauch abgerechnet?":"Рассчитано по потреблению?",
  "CO2-Aufteilung ausgewiesen?":"Распределение CO2 указано?",
  "CO2 kg je m² und Jahr":"CO2 кг на м² в год",
  "Dein CO2-Anteil (%)":"Ваша доля CO2 (%)",
  "Monatliche Verbrauchsinfo erhalten?":"Ежемесячная информация о потреблении получена?",
  "Zähler fernablesbar?":"Счётчики считываются дистанционно?",
  "Bitte den Abrechnungszeitraum angeben (bis nach von).":"Укажите расчётный период (окончание после начала).",
  "Zwei Abrechnungen mit demselben Zeitraum – bitte zuerst die andere löschen.":"Два расчёта с одинаковым периодом — сначала удалите другой.",
  "Es wurde nichts gespeichert – fehlende Berechtigung?":"Ничего не сохранено — нет прав?",
  "Es wurde nichts gelöscht – fehlende Berechtigung?":"Ничего не удалено — нет прав?",
  "Abrechnung gelöscht":"Расчёт удалён",
  "Dateien werden abgelegt …":"Файлы сохраняются …",
  "All-Home liest die Abrechnung … (20–60 Sek.)":"All-Home считывает расчёт … (20–60 сек.)",
  "Kein Dokument zum Auslesen gefunden.":"Не найден документ для считывания.",
  "Zu viele oder zu große Dateien für einen Durchgang – bitte einzeln ablegen.":"Слишком много или слишком большие файлы для одного прохода — сохраните их по отдельности.",
  "Auslesen fehlgeschlagen":"Считать не удалось",
  "Position":"Позиция",
  "Art nach § 35a":"Вид по § 35a",
  "davon Arbeitskosten":"из них стоимость работ",
  "Ermäßigung 20 %":"Вычет 20 %",
  "Keine steuerlich absetzbaren Positionen erfasst.":"Нет позиций, вычитаемых из налога.",
  "Ende der Einwendungsfrist":"Конец срока для возражений",
  "Nächste Nebenkostenabrechnung":"Следующий расчёт коммунальных платежей",
  "Muss spätestens kommen":"Должен прийти не позднее",
  "bis zu {0}":"до {0}",
  "Nachzahlung {0} offen":"Доплата {0} не оплачена",
  "Danach gilt die Abrechnung als anerkannt.":"После этого расчёт считается принятым.",
  "Nebenkostenabrechnung überfällig":"Расчёт коммунальных платежей просрочен",
  "Neue Vorauszahlung {0}":"Новый аванс {0}",
  "Jährliche Abrechnung ablegen – All-Home vergleicht die Jahre und prüft sie.":"Сохраняйте ежегодный расчёт — All-Home сравнит годы и проверит их.",
  "{0} Abrechnung":"Расчётов: {0}",
  "{0} Abrechnungen":"Расчётов: {0}",
  "{0} Auffälligkeit":"Замечаний: {0}",
  "{0} Auffälligkeiten":"Замечаний: {0}",
  "Hauswart":"Дворник / завхоз",
  "Gebäudereinigung":"Уборка здания",
  "Müllbeseitigung":"Вывоз мусора",
  "Gartenpflege":"Уход за садом",
  "Aufzug":"Лифт",
  "Allgemeinstrom":"Электричество в местах общего пользования",
  "Straßenreinigung & Winterdienst":"Уборка улиц и зимняя уборка",
  "Antenne, Kabel, Glasfaser":"Антенна, кабель, оптоволокно",
  "Wäschepflege":"Прачечная",
  "Nicht umlagefähig":"Не перекладывается на арендатора",
  "Wohneinheiten":"Квартиры",
  "Miteigentumsanteile":"Доли совместной собственности",
  "Direkt zugeordnet":"Отнесено напрямую",
  "Sonstiger Schlüssel":"Другой ключ",
  "Öl":"Жидкое топливо",
  "Wärmepumpe":"Тепловой насос",
  "Pellets / Holz":"Пеллеты / дрова",
  "Sonstige":"Прочее",
  "Auffälligkeiten, Fristen, offene Nachzahlung.":"Замечания, сроки, неоплаченная доплата.",


/* ---- Scanner (1.6.0) 2 ---- */
  "Anbieter und Vertragsart passen.":"Поставщик и вид договора совпадают.",


/* ---- Scanner (1.6.0) ---- */
  "Scannen":"Сканировать",
  "Mehrere Seiten · PDF oder JPG":"Несколько страниц · PDF или JPG",
  "Das Dokument scheint von „{0}“ zu sein, der Vertrag ist bei „{1}“.":"Документ, похоже, от «{0}», а договор заключён с «{1}».",
  "Bitte prüfen, bevor etwas übernommen wird.":"Пожалуйста, проверь, прежде чем что-то переносить.",
  "Anderem Vertrag zuordnen":"Привязать к другому договору",
  "Trotzdem bei „{0}“ lassen":"Всё равно оставить у «{0}»",
  "Einem Vertrag zuordnen":"Привязать к договору",
  "Abgleich mit „{0}“":"Сверка с «{0}»",
  "Alles stimmt mit dem Vertrag überein.":"Всё совпадает с договором.",
  "Angehakt wird übernommen. Abweichende Werte bitte prüfen.":"Отмеченное будет перенесено. Отличающиеся значения проверь.",
  "Der Preis steigt":"Цена повышается",
  "Bei einer Preiserhöhung besteht oft ein Sonderkündigungsrecht – meist 4 Wochen ab Zugang des Schreibens.":"При повышении цены часто есть право досрочного расторжения (Sonderkündigungsrecht) – обычно 4 недели с получения письма.",
  "Nichts angehakt":"Ничего не отмечено",
  "Nichts übernehmen":"Ничего не переносить",
  "Neuer Beitrag: {0}":"Новый взнос: {0}",
  "Neuer Betrag: {0}":"Новая сумма: {0}",
  "laut {0} vom {1}":"по документу «{0}» от {1}",
  "bisher {0}":"сейчас {0}",
  "Nicht übernehmen":"Не переносить",
  "Bisheriger Betrag bleibt":"Прежняя сумма остаётся", "Nicht übernommen":"Не перенесено",
  "Es wurde nichts geändert – fehlende Berechtigung?":"Ничего не изменилось – нет прав?",
  "Übernommen":"Перенесено",
  "Ohne KI abgelegt":"Сохранено без ИИ",
  "Auslesen lässt sich jederzeit nachholen.":"Считать можно в любой момент позже.",
  "Seiten":"Страницы",
  "Seiten hinzufügen":"Добавить страницы",
  "Nicht alle Seiten sind erreichbar.":"Не все страницы доступны.",
  "Seite {0}":"Страница {0}",
  "Vorherige Seite":"Предыдущая страница",
  "Seite {0} von {1}":"Страница {0} из {1}",
  "Nächste Seite":"Следующая страница",
  "Seite in neuem Tab öffnen":"Открыть страницу в новой вкладке",
  "All-Home liest …":"All-Home считывает …",
  "Datei zu groß für die Analyse (max. ca. 14 MB).":"Файл слишком большой для анализа (макс. ок. 14 МБ).",
  "Arztdokument scannen":"Сканировать медицинский документ",
  "Scanner":"Сканер",
  "Licht":"Свет",
  "Fotos wählen":"Выбрать фото",
  "Fotos":"Фото",
  "Aufnehmen":"Снять",
  "Seiten ansehen":"Посмотреть страницы",
  "Kamera startet …":"Камера запускается …",
  "Kamera-App öffnen":"Открыть приложение камеры",
  "Dokument ins Bild halten":"Наведи камеру на документ",
  "Manuell":"Вручную",
  "Höchstens {0} Seiten je Dokument.":"Не больше {0} страниц на документ.",
  "Aufnahme fehlgeschlagen":"Снимок не удался",
  "Fotos werden vorbereitet …":"Фото готовятся …",
  "Foto {0} von {1} wird vorbereitet …":"Фото {0} из {1} готовится …",
  "Foto wird vorbereitet …":"Фото готовится …",
  "Seite hinzufügen":"Добавить страницу",
  "Kein Rand erkannt – unter „Zuschneiden“ die Ecken setzen.":"Край не распознан – задай углы в «Обрезать».",
  "Für alle Seiten":"Для всех страниц",
  "Zuschneiden":"Обрезать",
  "Drehen":"Повернуть",
  "Filter":"Фильтр",
  "Neu aufnehmen":"Переснять",
  "Ganzes Bild":"Весь снимок",
  "Ecken oder Kanten ziehen – die Lupe zeigt die genaue Stelle.":"Тяни углы или края – лупа покажет точное место.",
  "Kein Rand erkannt – bitte die Ecken von Hand setzen.":"Край не распознан – задай углы вручную.",
  "Wird an „{0}“ angefügt":"Будет добавлено к «{0}»",
  "Landet im Bereich Gesundheit":"Попадёт в раздел «Здоровье»",
  "All-Home liest aus und schlägt die Zuordnung vor.":"All-Home считает документ и предложит привязку.",
  "Seiten anfügen":"Добавить страницы",
  "Scan speichern":"Сохранить скан",
  "Format":"Формат",
  "Alle Seiten in einer PDF-Datei.":"Все страницы в одном PDF-файле.",
  "Eine PDF-Datei.":"Один PDF-файл.",
  "Ein Dokument mit einem Bild je Seite.":"Один документ, по изображению на страницу.",
  "Ein Foto im JPG-Format.":"Одно фото в формате JPG.",
  "Danach neu auslesen":"Затем считать заново",
  "Mit KI auslesen":"Считать с помощью ИИ",
  "Die KI liest das ganze Dokument noch einmal und gleicht mit dem Vertrag ab.":"ИИ заново прочитает весь документ и сверит с договором.",
  "Erkennt Anbieter, Beträge und Fristen und macht den Text durchsuchbar.":"Распознаёт поставщика, суммы и сроки и делает текст доступным для поиска.",
  "Nur ablegen – Auslesen lässt sich später nachholen.":"Только сохранить – считать можно позже.",
  "Anfügen":"Добавить",
  "Die Seiten bleiben als Entwurf auf diesem Gerät.":"Страницы остаются черновиком на этом устройстве.",
  "Zurück zu den Seiten":"Назад к страницам",
  "Seite {0} von {1} wird aufbereitet …":"Страница {0} из {1} обрабатывается …",
  "Seite wird aufbereitet …":"Страница обрабатывается …",
  "Keine Internetverbindung. Speichern, sobald du wieder online bist.":"Нет интернета. Сохрани, когда снова будешь онлайн.",
  "Seiten werden aufbereitet …":"Страницы обрабатываются …",
  "Das PDF wird größer als 15 MB – bitte auf mehrere Dokumente aufteilen.":"PDF получится больше 15 МБ – раздели на несколько документов.",
  "Wird hochgeladen …":"Загрузка …",
  "Seite {0} von {1} wird hochgeladen …":"Страница {0} из {1} загружается …",
  "PDF wird erweitert …":"PDF дополняется …",
  "Dieses PDF ist geschützt – Seiten lassen sich nicht anfügen. Scanne die Seiten als eigenes Dokument.":"Этот PDF защищён – страницы добавить нельзя. Отсканируй их как отдельный документ.",
  "Dieses PDF lässt sich nicht erweitern.":"Этот PDF нельзя дополнить.",
  "Das PDF wird größer als 15 MB – bitte als eigenes Dokument speichern.":"PDF получится больше 15 МБ – сохрани как отдельный документ.",
  "Das Dokument ließ sich nicht ändern.":"Документ не удалось изменить.",
  "PDF wird angehängt …":"PDF добавляется …",
  "Eines der PDFs ist geschützt – Anhängen geht nicht.":"Один из PDF защищён – добавить нельзя.",
  "Anhängen fehlgeschlagen":"Добавить не удалось",
  "Mit der Kamera, hinten angefügt":"Камерой, добавляется в конец",
  "PDF-Datei anhängen":"Добавить PDF-файл",
  "Alle Seiten der Datei kommen hinten dazu":"Все страницы файла добавятся в конец",
  "PDF-Werkzeug konnte nicht geladen werden.":"Не удалось загрузить инструмент PDF.",
  "Angefangener Scan":"Начатый скан",
  "{0} vom {1}, {2} Uhr – nur auf diesem Gerät gespeichert.":"{0} от {1}, {2} – сохранено только на этом устройстве.",
  "Fortsetzen":"Продолжить",
  "Verwerfen und neu beginnen":"Удалить и начать заново",
  "Filter für alle Seiten übernommen":"Фильтр применён ко всем страницам",
  "Die Ecken überkreuzen sich – bitte korrigieren.":"Углы пересекаются – исправь, пожалуйста.",
  "Im Text gefunden":"Найдено в тексте",
  "{0} Seite":"Страниц: {0}",
  "{0} Seiten":"Страниц: {0}",
  "{0} Angabe übernehmen":"Перенести данные: {0}",
  "{0} Angaben übernehmen":"Перенести данные: {0}",
  "{0} Seite ansehen":"Посмотреть страницы: {0}",
  "{0} Seiten ansehen":"Посмотреть страницы: {0}",
  "{0} Datei ist kein lesbares Foto.":"Нечитаемых фото: {0}.",
  "{0} Dateien sind keine lesbaren Fotos.":"Нечитаемых фото: {0}.",
  "{0} Seite anfügen":"Добавить страницы: {0}",
  "{0} Seiten anfügen":"Добавить страницы: {0}",
  "{0} Seite angefügt":"Добавлено страниц: {0}",
  "{0} Seiten angefügt":"Добавлено страниц: {0}",
  "{0} Seite angehängt":"Добавлено страниц: {0}",
  "{0} Seiten angehängt":"Добавлено страниц: {0}",
  "Auto":"Авто",
  "Original":"Оригинал",
  "Graustufen":"Оттенки серого",
  "Schwarzweiß":"Чёрно-белый",
  "Volltext für die Suche":"Полный текст для поиска",


/* ---- Kurze Fristbeschriftungen ---- */
  "Mindestlaufzeit (Monate)":"Минимальный срок (Mindestlaufzeit, мес.)",
  "Kündigungsfrist (Monate)":"Срок уведомления (Kündigungsfrist, мес.)",
  "Verlängerung (Monate)":"Продление (мес.)",
  "0 = keine":"0 = нет",
  "0,5 = 2 Wochen":"0,5 = 2 недели",
  "1 = monatlich":"1 = ежемесячно",


/* ---- KI-Kosten ---- */
  "KI-Kosten":"Расходы на ИИ",
  "Wer, wann, wie viel":"Кто, когда, сколько",
  "Nur für Admins des Hauses.":"Только для администраторов дома.",
  "ehemaliges Mitglied":"бывший участник",
  "Dieser Monat":"Этот месяц",
  "Gesamt":"Всего",
  "Nach Person":"По людям",
  "{0} diesen Monat":"{0} в этом месяце",
  "Einzelne Auswertungen":"Отдельные анализы",
  "Fehler":"Ошибка",
  "Noch keine KI-Auswertungen":"Анализов ИИ пока нет",
  "Umgerechnet aus US-Dollar (1 $ ≈ {0} €).":"Пересчитано из долларов США (1 $ ≈ {0} €).",
  "{0} Auswertung":"{0} анализ",
  "{0} Auswertungen":"{0} анализов",
  "Dokument auslesen":"Чтение документа",
  "Übersetzung":"Перевод",
  "AllTrack · Zählerfoto":"AllTrack · фото счётчика",
  "AllTrack · Tarif":"AllTrack · тариф",
  "AllTrack · Jahresabrechnung":"AllTrack · годовой расчёт",


/* ---- Feldprofile ---- */
  "Pflichtangabe":"Обязательное поле",
  "Bitte die mit * markierten Felder ausfüllen.":"Пожалуйста, заполните поля, отмеченные *.",
  "Laufzeit & Kündigung":"Срок и расторжение",
  "Laufzeit":"Срок",
  "Miete (€)":"Аренда (€)",
  "Abschlag / Gebühr (€)":"Аванс / сбор (€)",
  "Gebühr (€)":"Сбор (€)",
  "Rate (€)":"Платёж (€)",
  "Sparrate (€)":"Взнос накоплений (€)",
  "Vermieter":"Арендодатель (Vermieter)",
  "Bank / Kreditgeber":"Банк / кредитор",
  "Abschlag (€)":"Ежемесячный аванс (Abschlag, €)",
  "Versorger":"Поставщик",
  "Händler":"Продавец",
  "Entsorger / Gemeinde":"Вывоз мусора / община",
  "Zollamt":"Таможня (Zollamt)",
  "Steuer (€)":"Налог (€)",
  "Leasinggeber":"Лизингодатель",
  "Bank":"Банк",
  "Kontoführung (€)":"Обслуживание счёта (€)",
  "Jahresgebühr (€)":"Годовая плата (€)",
  "Bank / Broker":"Банк / брокер",
  "Bausparkasse":"Строительная сберкасса (Bausparkasse)",
  "Studio":"Студия",
  "Beitrag (€)":"Взнос (€)",
  "Club":"Клуб",
  "Beitragsservice":"Служба взносов (Beitragsservice)",
  "Gemeinde / Stadt":"Община / город",
  "Versicherer":"Страховщик",
  "Krankenkasse / Versicherer":"Больничная касса / страховщик",


/* ---- Gesamttest Fristen ---- */
  "Nach der Mindestlaufzeit jederzeit mit höchstens 1 Monat Frist kündbar – das ist hier schon eingerechnet.":"После минимального срока договор можно расторгнуть в любой момент с уведомлением не более чем за 1 месяц – это уже учтено.",
  "Nichts gespeichert – fehlende Berechtigung oder der Vertrag ist weg.":"Ничего не сохранено – нет прав или договор уже удалён.",
  "Letzter Kündigungstag für {0}. Kündbar zum {1} – ohne Kündigung verlängert sich der Vertrag.":"Последний день для расторжения договора {0}. Расторгнуть можно к {1} – без расторжения договор продлится.",


/* ---- Dokumente ---- */
  "Noch keine Dokumente":"Документов пока нет",
  "Hochladen":"Загрузить",
  "Alle":"Все",
  "Dokument suchen":"Найти документ",
  "Nichts gefunden.":"Ничего не найдено.",


/* ---- 1.3.2: Löschen nachprüfen ---- */
  "Es wurde nichts gelöscht – fehlende Berechtigung oder das Dokument ist schon weg.":"Ничего не удалено — нет прав или документ уже удалён.",
  "Nur {0} von {1} Dokumenten wurden gelöscht – fehlende Berechtigung?":"Удалено только {0} из {1} документов — нет прав?",
  "Es wurde nichts gelöscht – fehlende Berechtigung oder der Vertrag ist schon weg.":"Ничего не удалено — нет прав или договор уже удалён.",


/* ---- 1.3.1: Ablage-Auswahl ---- */
  "Auswählen":"Выбрать",
  "Dokumente zum Löschen antippen":"Отметьте документы для удаления",
  "Auswahl aufheben":"Снять выбор",
  "Alle auswählen":"Выбрать все",


/* ---- 1.3.1: Ablage ---- */
  "Ohne Vertrag":"Без договора",
  "Alles zugeordnet":"Всё распределено",
  "{0} Dokument gelöscht":"Удалено документов: {0}",
  "{0} Dokumente gelöscht":"Удалено документов: {0}",


/* ---- 1.3: AllTrack optional ---- */
  "Aus – alles wird in All-Home geführt":"Выкл. — всё ведётся в All-Home",
  "nichts gespiegelt":"ничего не передаётся",
  "An":"Вкл.",
  "Automatisch":"Автоматически",
  "keine Daten in AllTrack":"в AllTrack нет данных",
  "An, sobald AllTrack für dieses Haus Tarife hat.":"Включается, как только в AllTrack есть тарифы для этого дома.",
  "Strom, Gas und Wasser kommen aus AllTrack und werden dort gepflegt.":"Электричество, газ и вода берутся из AllTrack и ведутся там.",
  "Aus":"Выкл.",
  "Alles in All-Home führen. AllTrack bleibt unberührt.":"Вести всё в All-Home. AllTrack остаётся без изменений.",
  "AllTrack-Verbindung":"Связь с AllTrack",
  "Auch in All-Home erfasst":"Также внесено в All-Home",
  "Zählt nicht zu den Kosten, solange AllTrack verbunden ist.":"Не учитывается в расходах, пока подключён AllTrack.",


/* ---- 1.2: Fahrzeuge, KI-Stufen, Logo-Verwaltung ---- */
  "Weitere":"Прочие",
  "KI":"ИИ",
  "Verwaltung":"Администрирование",
  "Anbieter-Logos":"Логотипы поставщиков",
  "Bitte wählen …":"Выберите …",
  "Vertragsart":"Вид договора",
  "Bitte die Vertragsart wählen.":"Выберите вид договора.",
  "Die FIN hat normalerweise 17 Zeichen (ohne I, O, Q).":"VIN (FIN) обычно состоит из 17 знаков (без I, O, Q).",
  "Die HSN (zu 2.1) besteht aus 4 Ziffern.":"Код производителя (HSN, поле 2.1) состоит из 4 цифр.",
  "Die TSN (zu 2.2) besteht aus Buchstaben und Ziffern – für die Versicherung zählen die ersten 3.":"Код типа (TSN, поле 2.2) состоит из букв и цифр — для страховки важны первые 3.",
  "Nur für App-Admins.":"Только для администраторов приложения.",
  "Ohne Logo":"Без логотипа",
  "Logo hinzufügen":"Добавить логотип",
  "Verzeichnis":"Каталог",
  "Anbieter suchen":"Найти поставщика",
  "aus":"выкл.",
  "Neues Logo":"Новый логотип",
  "Trifft hier auf:":"Совпадает с:",
  "Trifft im aktuellen Haus auf keinen Vertrag.":"В текущем доме не совпадает ни с одним договором.",
  "Logo bearbeiten":"Изменить логотип",
  "Bild hochladen":"Загрузить изображение",
  "Suchwörter (mit Komma)":"Ключевые слова (через запятую)",
  "Website":"Сайт",
  "Holen":"Загрузить",
  "Aktiv":"Активен",
  "Bitte zuerst die Website eintragen, z. B. axa.de.":"Сначала укажите сайт, например axa.de.",
  "Logo gefunden":"Логотип найден",
  "Bildformat wird nicht unterstützt. Bitte PNG, JPG oder WebP.":"Формат не поддерживается. Используйте PNG, JPG или WebP.",
  "Das Bild ist zu groß (max. 5 MB).":"Изображение слишком большое (макс. 5 МБ).",
  "Bild übernommen":"Изображение принято",
  "Hochladen fehlgeschlagen":"Не удалось загрузить",
  "Name und mindestens ein Suchwort angeben.":"Укажите название и хотя бы одно ключевое слово.",
  "Bitte ein Bild hochladen oder von der Website holen.":"Загрузите изображение или получите его с сайта.",
  "Logo „{0}“ löschen?":"Удалить логотип «{0}»?",
  "Gelöscht":"Удалено",
  "{0} Logo":"Логотипов: {0}",
  "{0} Logos":"Логотипов: {0}",
  "{0} Anbieter ohne Logo":"Поставщиков без логотипа: {0}",
  "Schnell":"Быстро",
  "Gründlich":"Тщательно",
  "Maximal":"Максимум",
  "Klare Fotos und einfache Belege":"Чёткие фото и простые документы",
  "Mehrseitige Verträge, schwierige Fotos":"Многостраничные договоры, сложные фото",
  "HSN (zu 2.1)":"Код производителя (HSN, поле 2.1)",
  "TSN (zu 2.2)":"Код типа (TSN, поле 2.2)",
  "Fahrzeugschein":"Свидетельство о регистрации ТС (Fahrzeugschein)",


/* ---- 1.1: Häuser & Mitglieder, Einzahl, Zahlen ---- */
  "Haus wählen":"Выбрать дом",
  "Haushalte nicht erreichbar":"Хозяйства недоступны",
  "Häuser & Mitglieder":"Дома и участники",
  "hier":"здесь",
  "Bitte eine Zahl eingeben, z. B. 9,90.":"Введите число, например 9,90.",
  "Gekündigt zum":"Расторгнут с",
  "Es muss immer mindestens einen Admin geben. Ernenne zuerst jemand anderen zum Admin.":"Всегда должен быть хотя бы один администратор. Сначала назначьте администратором кого-то другого.",
  "Das ist dein einziger Haushalt. Lege zuerst einen weiteren an.":"Это ваше единственное хозяйство. Сначала создайте ещё одно.",
  "Dafür brauchst du Admin-Rechte in diesem Haus.":"Для этого нужны права администратора в этом доме.",
  "Der Code ist ungültig oder abgelaufen.":"Код недействителен или истёк.",
  "Du bist kein Mitglied dieses Hauses.":"Вы не участник этого дома.",
  "Keine Adresse":"Адрес не указан",
  "Admin":"Админ",
  "Neues Haus anlegen":"Добавить дом",
  "Mit Einladungscode beitreten":"Присоединиться по коду",
  "Nicht gefunden":"Не найдено",
  "Du":"Вы",
  "Mitglied":"Участник",
  "Zu diesem Haus wechseln":"Перейти в этот дом",
  "Name & Adresse bearbeiten":"Изменить название и адрес",
  "Mitglieder":"Участники",
  "Person einladen":"Пригласить человека",
  "Mitglieder verwalten können nur Admins.":"Управлять участниками могут только администраторы.",
  "Haus löschen":"Удалить дом",
  "Häuser & Mitglieder verwalten":"Управлять домами и участниками",
  "Jetzt in „{0}“":"Теперь в «{0}»",
  "Haus bearbeiten":"Изменить дом",
  "Neues Haus":"Новый дом",
  "z. B. Wohnung Frankfurt":"например, квартира во Франкфурте",
  "Adresse":"Адрес",
  "Straße Nr., PLZ Ort":"Улица, дом, индекс, город",
  "Haus anlegen":"Создать дом",
  "Bitte einen Namen eingeben.":"Введите название.",
  "„{0}“ angelegt":"«{0}» создан",
  "Mit Code beitreten":"Присоединиться по коду",
  "Einladungscode":"Код приглашения",
  "Beitreten":"Присоединиться",
  "Bitte den Code aus der Einladung eingeben.":"Введите код из приглашения.",
  "Komm in unseren Haushalt „{0}“ bei All-Home. Code: {1} (14 Tage gültig) – {2}":"Присоединяйся к нашему хозяйству «{0}» в All-Home. Код: {1} (действует 14 дней) – {2}",
  "Die Person meldet sich mit eigenem Konto an und gibt unter Mehr › Häuser & Mitglieder diesen Code ein. Er gilt 14 Tage und nur einmal.":"Человек входит в свою учётную запись и вводит этот код в разделе «Ещё › Дома и участники». Код действует 14 дней и только один раз.",
  "Einladung teilen":"Поделиться приглашением",
  "Code kopieren":"Скопировать код",
  "Kopiert":"Скопировано",
  "Kopieren ging nicht – bitte den Code abschreiben.":"Не удалось скопировать — перепишите код вручную.",
  "Einziger Admin – bleibt es, bis jemand anderes Admin ist.":"Единственный администратор — останется им, пока администратором не станет кто-то другой.",
  "Meine Admin-Rechte abgeben":"Отказаться от прав администратора",
  "Admin-Rechte entziehen":"Отозвать права администратора",
  "Zum Admin machen":"Сделать администратором",
  "Aus dem Haus entfernen":"Удалить из дома",
  "Ist jetzt Admin":"Теперь администратор",
  "Admin-Rechte entzogen":"Права администратора отозваны",
  "Entfernt":"Удалено",
  "Haus verlassen":"Покинуть дом",
  "Du hast das Haus verlassen.":"Вы покинули дом.",
  "Du bist das letzte Mitglied. Mit dem Verlassen werden Verträge, Dokumente, Gesundheit und die AllTrack-Zählerstände dieses Hauses gelöscht.":"Вы последний участник. При выходе будут удалены договоры, документы, раздел здоровья и показания счётчиков AllTrack этого дома.",
  "Verlassen und löschen":"Покинуть и удалить",
  "„{0}“ verlassen und gelöscht":"Вы покинули «{0}», дом удалён",
  "Inzwischen gibt es weitere Mitglieder – bitte die Seite neu laden.":"Тем временем появились другие участники — перезагрузите страницу.",
  "Endgültig – nicht rückgängig zu machen":"Окончательно — отменить нельзя",
  "Löscht für alle {0} Mitglieder: Verträge, Dokumente, Gesundheit und die AllTrack-Zählerstände dieses Hauses.":"Удаляет для всех участников ({0}): договоры, документы, раздел здоровья и показания счётчиков AllTrack этого дома.",
  "Löscht Verträge, Dokumente, Gesundheit und die AllTrack-Zählerstände dieses Hauses.":"Удаляет договоры, документы, раздел здоровья и показания счётчиков AllTrack этого дома.",
  "Zum Bestätigen „{0}“ eintippen":"Для подтверждения введите «{0}»",
  "Endgültig löschen":"Удалить окончательно",
  "Der Name stimmt nicht überein.":"Название не совпадает.",
  "Wird gelöscht …":"Удаляется …",
  "„{0}“ gelöscht":"«{0}» удалён",
  "{0} Tag":"{0} дн.",
  "{0} Monat":"{0} мес.",
  "{0} Art übernehmen":"Применить ({0})",
  "{0} Vertrag":"Договоров: {0}",
  "{0} Haus":"Домов: {0}",
  "{0} Häuser":"Домов: {0}",
  "{0} Mitglied":"Участников: {0}",
  "{0} Mitglieder":"Участников: {0}",
  "{0} Dokument":"Документов: {0}",
  "{0} Dokument verliert die Zuordnung.":"Документов потеряют привязку: {0}.",
  "{0} Dokument ohne Vertrag":"Документов без договора: {0}",
  "{0} Dokument wartet auf die KI":"Документов ждут анализа ИИ: {0}",


/* ---- Etappen 3–6: Verträge, Dokumente, Gesundheit, Vorschläge ---- */
  "{0} von {1}":"{0} из {1}",
  "Unbekannter Fehler":"Неизвестная ошибка",
  "vor {0} Tagen":"{0} дн. назад",
  "heute":"сегодня",
  "morgen":"завтра",
  "in {0} Tagen":"через {0} дн.",
  "Beendet":"Завершён",
  "Gekündigt zum {0}":"Расторгнут с {0}",
  "Gekündigt":"Расторгнут",
  "Jederzeit kündbar":"Расторжение в любое время",
  "Kündigungsfrist {0}":"Срок расторжения: {0}",
  "Fristen unbekannt":"Сроки неизвестны",
  "Vertragsbeginn und Laufzeit ergänzen, dann rechnet All-Home.":"Укажите начало и срок договора — тогда All-Home всё рассчитает.",
  "Kündbar zum {0}":"Расторжение возможно с {0}",
  "Letzter Kündigungstag: {0} ({1})":"Последний день для расторжения: {0} ({1})",
  "nach neuem Recht monatlich kündbar":"по новому закону расторжение ежемесячно",
  "verlängert sich um {0} Monate":"продлевается на {0} мес.",
  "unbekannt":"неизвестно",
  "2 Wochen":"2 недели",
  "1 Monat":"1 месяц",
  "{0} Tage":"{0} дн.",
  "{0} Monate":"{0} мес.",
  "Hauptnavigation":"Основная навигация",
  "Neu hinzufügen":"Добавить новое",
  "Suchen":"Поиск",
  "All-Home wird geladen …":"All-Home загружается …",
  "Mein Haushalt":"Моё хозяйство",
  "Sprache konnte nicht dauerhaft gespeichert werden.":"Не удалось сохранить язык.",
  "üblich":"обычно есть",
  "üblich {0}":"обычно {0}",
  "Ausgestellt am (Feld 4a)":"Дата выдачи (поле 4a)",
  "Ausstellungsdatum fehlt":"Нет даты выдачи",
  "Steht vorne in Feld 4a. Daraus ergibt sich die Umtauschfrist.":"Указана на лицевой стороне в поле 4a. По ней определяется срок обмена.",
  "Eintragen":"Указать",
  "Nach dem Ausstellungsdatum endet die Umtauschfrist schon am {0}.":"По дате выдачи срок обмена истекает уже {0}.",
  "in 6 Monaten":"через 6 месяцев",
  "Preisverlauf":"История цены",
  "bis {0}":"до {0}",
  "Preis bis {0} löschen":"Удалить цену до {0}",
  "Preis gelöscht":"Цена удалена",
  "Änderung":"Изменение",
  "Neuer Preis":"Новая цена",
  "Korrektur":"Исправление",
  "Gilt ab":"Действует с",
  "zum {0}, spätestens am {1} kündigen":"с {0}, уведомить не позднее {1}",
  "{0} von {1} Dokumenten gelesen":"Прочитано документов: {0} из {1}",
  "Wird angehalten …":"Останавливается …",
  "Anhalten":"Остановить",
  "{0} Dokument gelesen":"Прочитан {0} документ",
  "{0} Dokumente gelesen":"Прочитано документов: {0}",
  "Notfallmappe":"Папка на крайний случай",
  "Verträge und Nummern als PDF":"Договоры и номера в PDF",
  "Zusätzlich zu den Verträgen":"Кроме договоров",
  "Ausweise":"Документы, удостоверяющие личность",
  "Arzt":"Врач",
  "PDF erstellen":"Создать PDF",
  "PDF erstellt":"PDF создан",
  "PDF ließ sich nicht erstellen":"Не удалось создать PDF",
  "Nicht alles geladen – bitte neu laden und noch einmal versuchen.":"Загружено не всё – обновите страницу и попробуйте ещё раз.",
  "Von Hand ergänzen":"Дополнить от руки",
  "Vertrauensperson, Telefon":"Доверенное лицо, телефон",
  "Testament und Vollmachten liegen":"Завещание и доверенности хранятся",
  "Ersatzschlüssel":"Запасные ключи",
  "Zugang zu Passwörtern":"Доступ к паролям",
  "Vertraulich":"Конфиденциально",
  "Was hat dein Haushalt?":"Что есть в вашем хозяйстве?",
  "Hake ab, was bei dir läuft. Nur Angehaktes erscheint später in der App – alles andere bleibt dir aus den Augen.":"Отметьте то, что у вас есть. В приложении появится только отмеченное — остальное не будет вас отвлекать.",
  "Vorausgewählt: das Übliche":"Предварительно выбрано: обычный набор",
  "{0} Arten sind vorgeschlagen, weil fast jeder Haushalt sie hat. Korrigiere einfach, was bei dir anders ist.":"Предложено видов: {0} — они есть почти в каждом хозяйстве. Просто поправьте то, что у вас иначе.",
  "{0} Arten übernehmen":"Применить ({0})",
  "Pro Monat":"В месяц",
  "Pro Jahr":"В год",
  "in 60 Tagen":"за 60 дней",
  "{0} noch leer":"{0} пока пусты",
  "Noch nichts eingerichtet":"Ещё ничего не настроено",
  "Hake einmal ab, welche Verträge dein Haushalt hat.":"Отметьте один раз, какие договоры у вас есть.",
  "Jetzt einrichten":"Настроить сейчас",
  "Monat":"месяц",
  "Arten anpassen":"Изменить виды",
  "aus AllTrack":"из AllTrack",
  "noch nichts hinterlegt":"пока ничего не внесено",
  "{0} Verträge":"Договоров: {0}",
  "Letzter Kündigungstag":"Последний день для расторжения",
  "Sobald Verträge mit Fristen hinterlegt sind, erscheinen sie hier.":"Как только появятся договоры со сроками, они будут здесь.",
  "Haushaltskosten":"Расходы хозяйства",
  "Noch keine Kosten erfasst":"Расходы пока не внесены",
  "Trage bei deinen Verträgen die Kosten ein, dann erscheint hier die Aufschlüsselung.":"Укажите расходы в договорах — здесь появится разбивка.",
  "{0} von {1} angehakt":"отмечено {0} из {1}",
  "Angemeldet als {0}":"Вы вошли как {0}",
  "Abmelden":"Выйти",
  "Angemeldete Geräte":"Устройства со входом",
  "{0} Gerät":"Устройств: {0}",
  "{0} Geräte":"Устройств: {0}",
  "Unbekanntes Gerät":"Неизвестное устройство",
  "Dieses Gerät":"Это устройство",
  "Zuletzt {0}":"Последний раз {0}",
  "Alle anderen abmelden":"Выйти на всех других",
  "Alle anderen abmelden?":"Выйти на всех других устройствах?",
  "Gerät abmelden?":"Выйти на этом устройстве?",
  "Gerät abgemeldet":"Выход выполнен",
  "{0} Gerät muss sich neu anmelden.":"Устройств, где нужно войти заново: {0}.",
  "{0} Geräte müssen sich neu anmelden.":"Устройств, где нужно войти заново: {0}.",
  "{0} Gerät abgemeldet":"Выход выполнен на устройствах: {0}",
  "{0} Geräte abgemeldet":"Выход выполнен на устройствах: {0}",
  "Wird in AllTrack geführt":"Ведётся в AllTrack",
  "Tarife, Ablesungen und Jahresabrechnung liegen dort.":"Тарифы, показания и годовой расчёт находятся там.",
  "In AllTrack öffnen":"Открыть в AllTrack",
  "Anbieter":"Поставщик",
  "Abschlag":"Ежемесячный платёж",
  "Arbeitspreis":"Цена за единицу",
  "Grundpreis":"Базовая плата",
  "Kundennummer":"Номер клиента",
  "Gültig ab":"Действует с",
  "In AllTrack ist für diese Art noch kein Tarif erfasst.":"В AllTrack для этого вида тариф пока не внесён.",
  "{0} Dok.":"Док.: {0}",
  "Noch nichts hinterlegt":"Пока ничего не внесено",
  "Lade ein Dokument hoch oder trage den Vertrag von Hand ein.":"Загрузите документ или внесите договор вручную.",
  "Von Hand eintragen":"Внести вручную",
  "Vertrag nicht gefunden.":"Договор не найден.",
  "Neues Recht":"Новый закон",
  "unbekanntes Konto":"неизвестный аккаунт",
  "Person":"Человек",
  "{0} Person":"{0} человек",
  "{0} Personen":"{0} человек",
  "Als Person anlegen":"Добавить как человека",
  "Person zuordnen":"Привязать человека",
  "Als Seite anhängen":"Добавить как страницу",
  "Seiten zusammenführen":"Объединить страницы",
  "{0} Seiten desselben Schreibens – zusammenführen?":"{0} страниц(ы) одного письма – объединить?",
  "{0} Seiten zusammengeführt":"Страницы объединены: {0}",
  "{0} Dateien zu einem Dokument":"{0} файла(ов) объединены в один документ",
  "Seiten werden zusammengeführt …":"Страницы объединяются …",
  "Rückseite dazu (abgelegt {0})?":"Оборотная сторона (добавлена {0})?",
  "Rückseite von {0}?":"Оборотная сторона: {0}?",
  "Rückseite angehängt":"Оборотная сторона добавлена",
  "Die Seite ist angehängt, der doppelte Eintrag ließ sich aber nicht entfernen.":"Страница добавлена, но лишнюю запись удалить не удалось.",
  "Die Dokumente ließen sich der Person nicht zuordnen.":"Не удалось привязать документы к человеку.",
  "{0} Vertrag verliert die Zuordnung.":"{0} договор потеряет привязку.",
  "{0} Verträge verlieren die Zuordnung.":"Договоры потеряют привязку: {0}.",
  "Zusammengeführte Verträge":"Объединённые договоры",
  "Zusammengeführte Abrechnungen":"Объединённые расчёты",
  "Die alten Einträge im bisherigen Haushalt ließen sich nicht löschen – bitte dort von Hand entfernen.":"Старые записи в прежнем хозяйстве удалить не удалось – удалите их там вручную.",
  "Vertragsarten im Ziel nicht angehakt":"Типы договоров в новом хозяйстве не отмечены",
  "bitte im Ziel unter Mehr › Vertragsarten anhaken, sonst bleiben die Verträge dort unsichtbar.":"отметьте их там в разделе «Ещё › Виды договоров», иначе договоры не будут видны.",
  "Frist in den Kalender":"Срок в календарь",
  "Angaben":"Данные",
  "Kosten":"Расходы",
  "Vertragsnummer":"Номер договора",
  "Vertragsbeginn":"Начало договора",
  "Mindestlaufzeit":"Минимальный срок (Mindestlaufzeit)",
  "Kündigungsfrist":"Срок расторжения (Kündigungsfrist)",
  "Verlängerung":"Продление (Verlängerung)",
  "um {0} Monate":"на {0} мес.",
  "Status":"Статус",
  "gekündigt":"расторгнут",
  "beendet":"завершён",
  "Notizen":"Заметки",
  "Dokument hinzufügen":"Добавить документ",
  "Als gekündigt markieren":"Отметить как расторгнутый",
  "Wieder als aktiv markieren":"Снова отметить активным",
  "Vertrag bearbeiten":"Изменить договор",
  "Tarif / Produkt":"Тариф / продукт",
  "Kosten (€)":"Расходы (€)",
  "Zahlungsintervall":"Периодичность оплаты",
  "Zusätzliche Angaben":"Дополнительные данные",
  "Entspricht {0} pro Monat ({1} pro Jahr).":"Это {0} в месяц ({1} в год).",
  "{0} pro Jahr.":"{0} в год.",
  "Die Kündigungsfrist ist länger als die Mindestlaufzeit – bitte prüfen.":"Срок расторжения дольше минимального срока — проверьте.",
  "Die Kündigungsfrist ({0}) ist länger als die Mindestlaufzeit.":"Срок расторжения ({0}) дольше минимального срока договора.",
  "Der Vertragsbeginn liegt weit in der Zukunft ({0}).":"Начало договора далеко в будущем ({0}).",
  "Monatliche Kosten von {0} sind ungewöhnlich hoch – Tippfehler?":"Ежемесячные расходы {0} необычно высоки — опечатка?",
  "Für „{0}“ gibt es schon einen aktiven Vertrag. Doppelt versichert?":"Для «{0}» уже есть действующий договор. Двойное страхование?",
  "Gespeichert":"Сохранено",
  "Speichern fehlgeschlagen":"Не удалось сохранить",
  "Änderung fehlgeschlagen":"Не удалось изменить",
  "Löschen fehlgeschlagen":"Не удалось удалить",
  "Für diesen Vertrag ist keine Frist berechenbar.":"Для этого договора срок рассчитать невозможно.",
  "Kündigungsfrist: {0}":"Срок расторжения: {0}",
  "In 14 Tagen: Kündigungsfrist {0}":"Через 14 дней: срок расторжения {0}",
  "fehlt":"отсутствует",
  "tippen zum Hinzufügen":"нажмите, чтобы добавить",
  "Noch keine Dokumente zugeordnet.":"Документы пока не привязаны.",
  "Dokument prüfen":"Проверьте документ",
  "Eingelesen":"Считано",
  "Wird {0} zugeordnet":"Будет привязано к {0}",
  "PDF oder Fotos · mehrere möglich":"PDF или фото · можно несколько",
  "Vertrag eintragen":"Внести договор",
  "Bild konnte nicht verarbeitet werden.":"Не удалось обработать изображение.",
  "Bildformat wird nicht unterstützt. Bitte JPG, PNG oder PDF.":"Формат изображения не поддерживается. Используйте JPG, PNG или PDF.",
  "Netzwerkfehler beim Hochladen – bitte Verbindung prüfen und erneut versuchen.":"Ошибка сети при загрузке — проверьте соединение и попробуйте снова.",
  "Kein Haushalt aktiv.":"Нет активного хозяйства.",
  "Es läuft bereits ein Import.":"Импорт уже выполняется.",
  "Dokument {0} von {1} wird gelesen …":"Читается документ {0} из {1} …",
  "All-Home liest das Dokument … (10–30 Sek.)":"All-Home читает документ … (10–30 сек.)",
  "Datei":"Файл",
  "Format nicht unterstützt (nur PDF oder Foto).":"Формат не поддерживается (только PDF или фото).",
  "PDF größer als 12 MB":"PDF больше 12 МБ",
  "übersprungen – gleich wie „{0}“":"пропущено — совпадает с «{0}»",
  "gespeichert – KI-Guthaben leer, Analyse später":"сохранено — лимит ИИ исчерпан, анализ позже",
  "abgelegt, aber KI-Analyse fehlgeschlagen":"сохранено, но анализ ИИ не удался",
  "abgelegt, nichts erkannt":"сохранено, ничего не распознано",
  "eingelesen":"считано",
  "Passt zu „{0}“":"Подходит к «{0}»",
  "Kunden- oder Vertragsnummer stimmen überein.":"Номер клиента или договора совпадает.",
  "Zu „{0}“ zuordnen":"Привязать к «{0}»",
  "Neuen Vertrag anlegen":"Создать новый договор",
  "Nur ablegen":"Только сохранить",
  "KI-Guthaben aufgebraucht":"Лимит ИИ исчерпан",
  "Die Dokumente sind gespeichert, die Analyse lässt sich später nachholen.":"Документы сохранены, анализ можно выполнить позже.",
  "ansehen":"посмотреть",
  "Weitere hochladen":"Загрузить ещё",
  "Noch nicht ausgelesen":"Ещё не считано",
  "Die KI war beim Hochladen nicht verfügbar.":"При загрузке ИИ был недоступен.",
  "Beendet am {0}":"Завершён {0}",
  "Im Archiv":"В архиве",
  "endet heute":"заканчивается сегодня",
  "endet morgen":"заканчивается завтра",
  "endet in {0} Tagen":"заканчивается через {0} дн.",
  "Beginnt am {0}":"Начинается {0}",
  "beginnt am {0}":"начинается {0}",
  "gekündigt zum {0}":"расторгнут с {0}",
  "Archiv":"Архив",
  "Beendete Verträge":"Завершённые договоры",
  "{0} beendeter Vertrag im Archiv":"В архиве: {0}",
  "{0} beendete Verträge im Archiv":"В архиве: {0}",
  "Noch nichts im Archiv":"В архиве пока пусто",
  "Nachfolger":"Новый договор",
  "Ersetzt":"Заменяет",
  "ab {0}":"с {0}",
  "Nachfolger: {0} ab {1}":"Новый договор: {0} с {1}",
  "Dieser Vertrag ist noch nicht gekündigt.":"Этот договор ещё не расторгнут.",
  "Zum {0} als gekündigt markieren":"Отметить расторгнутым с {0}",
  "{0} beginnt am {1} – alten Vertrag kündigen?":"{0} начинается {1} — расторгнуть старый договор?",
  "Die MaLo-ID hat 11 Ziffern, die letzte ist eine Prüfziffer – bitte prüfen.":"MaLo-ID состоит из 11 цифр, последняя — контрольная. Проверьте, пожалуйста.",
  "{0} Dokument noch nicht ausgelesen":"Не считано документов: {0}",
  "{0} Dokumente noch nicht ausgelesen":"Не считано документов: {0}",
  "Dokument {0} von {1} wird gelesen …":"Считывается документ {0} из {1} …",
  "{0} Dokument ausgelesen":"Считано документов: {0}",
  "{0} Dokumente ausgelesen":"Считано документов: {0}",
  "{0} ging nicht":"не удалось: {0}",
  "{0} gingen nicht":"не удалось: {0}",
  "Nichts ausgelesen":"Ничего не считано",
  "gespeichert – Analyse später":"сохранено — анализ позже",
  "Jetzt auslesen und dem passenden Vertrag zuordnen?":"Считать сейчас и привязать к подходящему договору?",
  "Art":"Вид",
  "nicht zugeordnet":"не привязано",
  "Betrag":"Сумма",
  "Öffnen":"Открыть",
  "Zuordnen":"Привязать",
  "Konnte Dokument nicht öffnen":"Не удалось открыть документ",
  "Dokument zuordnen":"Привязать документ",
  "Zuordnen fehlgeschlagen":"Не удалось привязать",
  "Datei konnte nicht geladen werden.":"Не удалось загрузить файл.",
  "Nichts erkannt.":"Ничего не распознано.",
  "Nachholen fehlgeschlagen":"Не удалось выполнить",
  "Noch keine Arztdokumente":"Медицинских документов пока нет",
  "Lade eine Arztrechnung oder einen Befund hoch. All-Home erkennt Fachrichtung, Arzt und Betrag selbst – und erklärt dir auf Wunsch, was abgerechnet wurde.":"Загрузите счёт врача или заключение. All-Home сам определит специальность, врача и сумму — и по желанию объяснит, за что выставлен счёт.",
  "Arztkosten {0}":"Медицинские расходы за {0}",
  "Gesamt erfasst":"Всего учтено",
  "{0} Dokumente":"Документов: {0}",
  "Steuerübersicht (CSV)":"Сводка для налоговой (CSV)",
  "Keine Dokumente für diese Auswahl.":"Нет документов для этого выбора.",
  "Personen verwalten":"Управление людьми",
  "Arzt / Praxis":"Врач / клиника",
  "Patient":"Пациент",
  "Behandlungsdatum":"Дата лечения",
  "Behandlung":"Лечение",
  "Stand {0}":"На {0}",
  "Auffälligkeiten":"На что обратить внимание",
  "Arztdokument erkannt":"Распознан медицинский документ",
  "Patient laut Dokument: {0}":"Пациент по документу: {0}",
  "„{0}“ als Person anlegen":"Создать человека «{0}»",
  "Prüfen / anpassen":"Проверить / изменить",
  "So ablegen":"Сохранить так",
  "Arztdokument bearbeiten":"Изменить медицинский документ",
  "Titel":"Название",
  "Fachrichtung":"Специальность",
  "Dokumentart":"Вид документа",
  "Arzt / Praxis / Klinik":"Врач / практика / клиника",
  "Betrag (€)":"Сумма (€)",
  "Behandlung / Anlass":"Лечение / причина",
  "Kein Arztdokument":"Не медицинский документ",
  "Verschieben fehlgeschlagen":"Не удалось переместить",
  "Personen":"Люди",
  "Noch keine Personen.":"Людей пока нет.",
  "Neue Person":"Новый человек",
  "Name":"Имя",
  "Anlegen fehlgeschlagen":"Не удалось создать",
  "{0} Dokumente verlieren die Zuordnung.":"Документов потеряют привязку: {0}.",
  "Keine Arztkosten mit Betrag erfasst.":"Медицинские расходы с суммой не найдены.",
  "Jahr":"Год",
  "Datum":"Дата",
  "Betrag (EUR)":"Сумма (EUR)",
  "Summen je Jahr und Person":"Итоги по годам и людям",
  "Anzahl":"Количество",
  "Summe (EUR)":"Итого (EUR)",
  "Einstellung konnte nicht gespeichert werden.":"Не удалось сохранить настройку.",
  "Letzter Kündigungstag: {0}":"Последний день для расторжения: {0}",
  "Ergänzen":"Дополнить",
  "Fast jeder Haushalt hat das":"Это есть почти в каждом хозяйстве",
  "Prüfen":"Проверить",
  "Zum Vertrag":"К договору",
  "Zwei Verträge für {0}":"Два договора по виду «{0}»",
  "{0} Dokumente ohne Vertrag":"Документов без договора: {0}",
  "{0} Dokumente warten auf die KI":"Документов ждут анализа ИИ: {0}",
  "Ausblenden":"Скрыть",
  "{0} weitere anzeigen":"Показать ещё {0}",
  "Weniger anzeigen":"Свернуть",
  "{0} ausgeblendet – einblenden":"Скрыто: {0} — показать",
  "Nur auf diesem Gerät ausgeblendet.":"Скрыто только на этом устройстве.",
  "Keine Antwort erhalten.":"Ответ не получен.",
  "Nichts gefunden für „{0}“.":"Ничего не найдено по запросу «{0}».",
  "Hake mindestens eine Art an.":"Отметьте хотя бы один вид.",
  "Daten nicht erreichbar":"Нет доступа к данным",
  "All-Home kommt gerade nicht an deine Daten.":"All-Home сейчас не может получить ваши данные.",
  "Keine Internetverbindung.":"Нет подключения к интернету.",
  "Der Server ist gerade nicht erreichbar.":"Сервер сейчас недоступен.",
  "Der Server hat einen Fehler gemeldet.":"Сервер сообщил об ошибке.",
  "Details":"Подробности",
  "Erneut versuchen":"Попробовать снова",
  "Das hat nicht geklappt":"Не получилось",
  "Wird gespeichert …":"Сохранение …",


/* ---- Rahmen & Navigation ---- */
"Start":"Обзор","Verträge":"Договоры","Vertrag":"Договор","Neu":"Новый",
"Gesundheit":"Здоровье","Mehr":"Ещё","Haushalt":"Хозяйство","Dokumente":"Документы",
"Dokument":"Документ","Einstellungen":"Настройки","Konto":"Аккаунт",
"Abbrechen":"Отмена","Speichern":"Сохранить","Löschen":"Удалить","Bearbeiten":"Изменить",
"Zurück":"Назад","Fertig":"Готово","Weiter":"Далее","Schließen":"Закрыть",
"Anlegen":"Создать","Hinzufügen":"Добавить","Übernehmen":"Применить",
"aktiv":"активен","keine":"нет","Sonstiges":"Прочее",

/* ---- Gruppen ---- */
"Wohnen & Energie":"Жильё и энергия","Mobilität":"Транспорт","Versicherungen":"Страхование",
"Kommunikation & Medien":"Связь и медиа","Finanzen":"Финансы","Mitgliedschaften":"Членства",
"Pflichten & Ausweise":"Обязательства и документы",

/* ---- Arten: Wohnen & Energie ---- */
"Miete":"Аренда",
"Wohneigentum / Finanzierung":"Своё жильё / кредит",
"Strom":"Электричество","Gas":"Газ","Wasser & Abwasser":"Вода и канализация",
"Fernwärme":"Центральное отопление","Heizöl / Pellets":"Мазут / пеллеты",
"Hausverwaltung / WEG":"Управление домом (WEG)",
"Heizungswartung":"Обслуживание отопления","Schornsteinfeger":"Трубочист",
"Müllabfuhr":"Вывоз мусора","Garage / Stellplatz":"Гараж / парковочное место",

/* ---- Arten: Mobilität ---- */
"Fahrzeug":"Автомобиль","KFZ-Steuer":"Транспортный налог (KFZ-Steuer)",
"Leasing / Autofinanzierung":"Лизинг / автокредит",
"Deutschlandticket / ÖPNV":"Проездной / общественный транспорт",
"Fahrrad / E-Bike":"Велосипед / электровелосипед",

/* ---- Arten: Versicherungen ---- */
"Privathaftpflicht":"Личная гражданская ответственность (Privathaftpflicht)",
"Hausrat":"Страхование имущества (Hausrat)",
"Wohngebäude":"Страхование строения (Wohngebäude)",
"KFZ-Versicherung":"Автострахование","Rechtsschutz":"Юридическая защита (Rechtsschutz)",
"Krankenversicherung":"Медицинское страхование","Zahnzusatz":"Доп. стоматология",
"Berufsunfähigkeit":"Потеря трудоспособности (Berufsunfähigkeit)",
"Unfallversicherung":"Страхование от несчастных случаев",
"Risikoleben":"Страхование жизни","Tierhalterhaftpflicht":"Ответственность владельца животного",
"Tierkrankenversicherung":"Страхование здоровья животного",
"Reiseversicherung":"Страхование поездок","Handy / Elektronik":"Телефон / электроника",
"Fahrradversicherung":"Страхование велосипеда",
"Weitere Versicherung":"Другая страховка",

/* ---- Arten: Kommunikation ---- */
"Internet / Festnetz":"Интернет / стационарный телефон","Mobilfunk":"Мобильная связь",
"Streaming Video":"Видеостриминг","Streaming Musik":"Музыкальный стриминг",
"Zeitung / Zeitschrift":"Газета / журнал","Cloud / Software-Abo":"Облако / подписка на ПО",

/* ---- Arten: Finanzen ---- */
"Girokonto":"Расчётный счёт","Kreditkarte":"Кредитная карта",
"Depot / Sparplan":"Брокерский счёт / накопления",
"Bausparvertrag":"Строительные накопления (Bausparvertrag)",
"Private Rente / Riester":"Частная пенсия / Riester","Ratenkredit":"Потребительский кредит",

/* ---- Arten: Mitgliedschaften ---- */
"Fitnessstudio":"Фитнес-клуб","Verein":"Клуб / объединение","Automobilclub":"Автоклуб",

/* ---- Arten: Pflichten & Ausweise ---- */
"Rundfunkbeitrag":"Взнос за телерадио (Rundfunkbeitrag)",
"Grundsteuer":"Налог на недвижимость (Grundsteuer)",
"Personalausweis":"Удостоверение личности","Reisepass":"Загранпаспорт",
"Führerschein":"Водительское удостоверение",

/* ---- Zusatzfelder ---- */
"Objekt / Adresse":"Объект / адрес","Fläche (m²)":"Площадь (м²)","Zimmer":"Комнаты",
"Nebenkosten (€/Monat)":"Коммунальные (€/мес.)","Zählernummer":"Номер счётчика","MaLo-ID":"MaLo-ID (точка поставки)",
"Jahresverbrauch":"Годовое потребление","Arbeitspreis (ct/Einheit)":"Цена за единицу (цент)",
"Grundpreis (€/Monat)":"Базовая плата (€/мес.)","Marke":"Марка","Modell":"Модель",
"Kennzeichen":"Гос. номер","Fahrgestellnummer (FIN)":"Номер кузова (FIN)",
"Erstzulassung":"Первая регистрация","HU gültig bis":"Техосмотр (HU) действует до",
"Deckungsumfang":"Объём покрытия","Deckungssumme (€)":"Страховая сумма (€)",
"Selbstbeteiligung (€)":"Франшиза (€)",
"Schadenfreiheitsklasse (SF)":"Класс безаварийности (SF)","SF-Beitragssatz (%)":"Ставка взноса SF (%)",
"Versichert ist":"Что застраховано","Versicherungsnummer":"Номер полиса",
"Tarif / Stufe":"Тариф / уровень","Rufnummer":"Номер телефона","Datenvolumen":"Объём трафика",
"Endgerät":"Устройство","Geschwindigkeit":"Скорость","Router / Hardware":"Роутер / оборудование",
"Profile / Geräte":"Профили / устройства","Zinssatz (%)":"Процентная ставка (%)",
"Restschuld (€)":"Остаток долга (€)","Laufzeit bis":"Срок до",
"Depot-/Vertragsnummer":"Номер счёта / договора","Leistungsumfang":"Объём услуг",
"Mitgliedsnummer":"Номер участника","Nächste Wartung":"Следующее обслуживание",
"Nächster Termin":"Следующая дата","Beitragsnummer":"Номер плательщика",
"Steuernummer / Aktenzeichen":"Налоговый номер / дело","Dokumentnummer":"Номер документа",
"Gültig bis":"Действует до","Ausstellende Behörde":"Выдавший орган","Inhaber":"Владелец",

/* ---- Pflichttermine ---- */
"Nächster Kehrtermin":"Следующая чистка","HU / TÜV fällig":"Техосмотр (HU/TÜV)",
"Nächste Fälligkeit":"Следующий платёж","Läuft ab":"Истекает","Umtausch fällig":"Пора заменить",

/* ---- Dokumentarten ---- */
"Rechnung":"Счёт","Police":"Полис","Kündigung":"Расторжение",
"Preisänderung":"Изменение цены","Schreiben":"Письмо","Letzte Rechnung":"Последний счёт",

/* ---- Zahlungsintervalle ---- */
"monatlich":"ежемесячно","vierteljährlich":"ежеквартально","halbjährlich":"раз в полгода",
"jährlich":"ежегодно","einmalig":"разово",

/* ---- Sprache & Darstellung ---- */
"Sprache":"Язык","Gilt nur für dich – andere im Haushalt behalten ihre Sprache.":"Действует только для вас — у остальных в хозяйстве язык не меняется.",
"Sprache umgestellt":"Язык изменён","Darstellung":"Оформление","Hell":"Светлое","Dunkel":"Тёмное",

/* ---- Aus AllTrack (1.18.0) ---- */
"Preiserhöhung ab {0}":"Повышение цены с {0}","Neuer Tarif ab {0}":"Новый тариф с {0}",
"Sonderkündigung bis {0} möglich":"Досрочное расторжение возможно до {0}",
"Preiserhöhung ab {0} · Sonderkündigung bis {1}":"Повышение цены с {0} · досрочное расторжение до {1}",
"Letzte Jahresabrechnung":"Последний годовой расчёт","Dokumente aus AllTrack":"Документы из AllTrack",
"Vertrag oder Tarif":"Договор или тариф","Jahresabrechnung":"Годовой расчёт","Beleg":"Квитанция",
"AllTrack · Dokument":"AllTrack · документ",

/* ---- Schnelle Korrekturen (1.24.0) ---- */
"Datei auswählen":"Выбрать файл","Jetzt lesen":"Прочитать сейчас","Neu lesen":"Прочитать заново",
"Fristen":"Сроки","Keine Fristen":"Нет сроков",
"Laufzeit ergänzen":"Указать срок договора","Beitragsrechnung":"Счёт на взнос",
"Hinzufügen zu „{0}“":"Добавить в «{0}»",
  /* 1.26.0 Zu erledigen */
  "Zu erledigen":"Нужно сделать",
  "Nichts zu tun":"Ничего делать не нужно",
  "Alle anzeigen":"Показать все",
  "Alle {0} anzeigen":"Показать все ({0})",
  "{0} im Jahr":"{0} в год",
  "Erledigt oder später: {0}":"Выполнено или позже: {0}",
  "Für alle im Haushalt":"Для всего хозяйства",
  "Später – nur für dich":"Позже — только для вас",
  "Morgen":"Завтра",
  "In einer Woche":"Через неделю",
  "Bis {0}":"До {0}",
  "Kommt am {0} wieder":"Снова появится {0}",
  "Später":"Позже",
  "Zuletzt erledigt":"Недавно выполнено",
  "Wieder zeigen":"Показать снова",
  "Wieder öffnen":"Открыть снова",
  "Jemand":"Кто-то",
  "Eintrag":"Запись",
  "Welche Hinweise willst du sehen?":"Какие подсказки показывать?",
  "Kündigungsbestätigung fehlt":"Нет подтверждения расторжения",
  "gekündigt am {0}":"расторгнут {0}",
  "neuer Preis ab {0}":"новая цена с {0}",
  "Schreiben vom {0}":"письмо от {0}",
  "Sonderkündigung bis {0}":"досрочное расторжение до {0}",
  "Vertragsbeginn und Mindestlaufzeit fehlen":"Не указаны начало договора и минимальный срок",
  "Vertragsbeginn fehlt":"Не указано начало договора",
  "Mindestlaufzeit fehlt":"Не указан минимальный срок",
  "Laufzeit prüfen":"Проверить срок договора",
  "Fehlt: {0}":"Не хватает: {0}",
  "Brauche ich nicht":"Не нужно",
  "Haushalt vervollständigen":"Дополнить хозяйство",
  "Einwände bis {0}":"Возражения до {0}",
  "Hätte bis {0} kommen müssen":"Должна была прийти до {0}",
  "Offene Dokumente":"Необработанные документы",
  "Ohne Vertrag oder noch nicht ausgelesen.":"Без договора или ещё не прочитаны.",
  "Fristen und fehlende Kündigungsbestätigungen.":"Сроки и отсутствующие подтверждения расторжения.",
  "Sonderkündigungsrecht, auch aus AllTrack, und neue Beträge laut Dokument.":"Право досрочного расторжения, в том числе из AllTrack, и новые суммы по документам.",
  /* 1.27.0 Aktionen ordnen */
  "Rückgängig gemacht":"Отменено",
  "Weitere Aktionen":"Другие действия",
  "Vertrag löschen":"Удалить договор",
  "„{0}“ löschen?":"Удалить «{0}»?",
  "Dokument löschen":"Удалить документ",
  "{0} Dokument löschen?":"Удалить документов: {0}?",
  "{0} Dokumente löschen?":"Удалить документов: {0}?",
  "Person löschen":"Удалить человека",
  "{0} aus dem Haus entfernen?":"Удалить {0} из дома?",
  "Die Person sieht danach nichts mehr davon.":"После этого человек ничего из него не увидит.",
  "Entfernen":"Удалить",
  "„{0}“ verlassen?":"Покинуть «{0}»?",
  "Du siehst danach nichts mehr aus diesem Haus.":"После этого вы ничего из этого дома не увидите.",
  "Logo löschen":"Удалить логотип",
  "Scan verwerfen?":"Удалить скан?",
  "Scan verwerfen":"Удалить скан",
  "Die Seite geht verloren.":"Страница пропадёт.",
  "{0} Seiten gehen verloren.":"Пропадёт страниц: {0}.",
  "Weiter scannen":"Сканировать дальше",
  "Als Korrektur übernehmen?":"Принять как исправление?",
  "Für {0} gibt es schon eine Abrechnung. Die bisherigen Werte werden ersetzt, ihre Dokumente bleiben erhalten.":"Для {0} расчёт уже есть. Прежние значения будут заменены, его документы сохранятся.",
  "Als Korrektur übernehmen":"Принять как исправление",
  "Abrechnung {0} löschen?":"Удалить расчёт {0}?",
  "Die Dokumente bleiben erhalten.":"Документы сохранятся.",
  "Registrierung von {0} ablehnen?":"Отклонить регистрацию {0}?",
  "Das Konto wird gelöscht.":"Аккаунт будет удалён.",
  "Passwort zurücksetzen?":"Сбросить пароль?",
  "Der Link geht an {0}.":"Ссылка придёт на {0}.",
  "Link schicken":"Отправить ссылку",
  "Erhöhen":"Увеличить",
  "All-Home ist stutzig":"All-Home насторожился",
  "Trotzdem speichern":"Всё равно сохранить",
  "Laden":"Скачать",
  "Für den Haushalt ausgeblendet":"Скрыто для всего хозяйства",
  "Ausgeblendet":"Скрыто",
  "Die Datei ist bereit.":"Файл готов.",
  "Teilen fehlgeschlagen":"Не удалось поделиться",
  "Teilen geht hier nicht – die Datei wurde heruntergeladen.":"Здесь нельзя поделиться — файл скачан.",
  /* 1.28.0 Navigation */
  "Vertragsarten":"Виды договоров",
  /* 1.29.0 Neu-Fluss */
  "Genauigkeit":"Точность",
  "Genauigkeit: {0}":"Точность: {0}",
  "nur diesmal":"только в этот раз",
  "Vertrag ohne Dokument":"Договор без документа",
  "Genauer lesen":"Прочитать точнее",
  "Noch einmal lesen":"Прочитать ещё раз",
  "Für knifflige Dokumente, dauert länger":"Для сложных документов, дольше",
  "Genauigkeit konnte nicht dauerhaft gespeichert werden.":"Не удалось сохранить точность.",
  /* 1.30.0 Bildsprache: Meldungen ohne Emoji */
  "Zurückgeschoben":"Возвращено",
  "{0} Dokument erschlossen":"{0} документ обработан",
  "{0} Dokumente erschlossen":"Документов обработано: {0}",
  "{0} ist freigegeben":"{0}: аккаунт подтверждён",
  "Link an {0} geschickt":"Ссылка отправлена на {0}",
  "„{0}“ zugeordnet":"«{0}» назначен",
  "Als gekündigt markiert":"Отмечен как расторгнутый",
  "Wieder aktiv":"Снова активен",
  "Vertrag gelöscht":"Договор удалён",
  "Kalender-Datei erstellt":"Файл календаря создан",
  "Dokument gelöscht":"Документ удалён",
  "Zurück in die Dokumente verschoben":"Возвращено в документы",
  "Person „{0}“ angelegt":"Человек «{0}» создан",
  "Person gelöscht":"Человек удалён",
  "Steuerübersicht erstellt":"Сводка для налоговой создана",
  /* 1.31.0 Lange Seiten und Suche */
  "Abschnitte":"Разделы",
  "Kategorien":"Категории",
  "Heizung":"Отопление",
  "Steuer":"Налог",
  "Warum?":"Почему?",
  "Wie wohnst du?":"Ваше жильё",
  "Zur Miete":"Аренда",
  "Im Eigentum":"Собственность",
  "Hast du ein Auto?":"У вас есть автомобиль?",
  "Verein oder Fitnessstudio?":"Клуб или фитнес-зал?",
  "Ja":"Да",
  "Deine Vertragsarten":"Ваши виды договоров",
  "Los geht’s":"Начать",
  "Selbst auswählen":"Выбрать самостоятельно",
  "Zuletzt gesucht":"Недавние запросы",
  "Verlauf löschen":"Очистить историю",
  "Verträge, Dokumente, Personen …":"Договоры, документы, люди …",
  /* 1.32.0 System */
  "Tarif endet am {0} · Zeit für einen Vergleich":"Тариф заканчивается {0} · время сравнить предложения",
  /* 1.36.0 */
  "Kündbar zum":"Расторжение к",
  "Ende des Vertragsjahres":"Конец договорного года",
  "Jahresende (31.12.)":"Конец года (31.12.)",
  "Eigenes Datum":"Своя дата",
  "Bitte das Datum für „Kündbar zum“ eintragen.":"Нужна дата для поля «Расторжение к».",
  "angenommen: {0}":"предположительно {0}",
  "gestern":"вчера",
  "/ Monat":"/ месяц",
  "/ Quartal":"/ квартал",
  "/ Halbjahr":"/ полгода",
  "/ Jahr":"/ год",
  "+ {0} NK":"+ {0} ЖКУ",
  "Nicht geladen: {0}":"Не загружено: {0}",
  "nicht geladen":"не загружено",
  "Erledigtes":"Выполненное",
  "Strom, Gas, Wasser":"Электричество, газ, вода",
  "ohne Strom, Gas, Wasser":"без электричества, газа и воды",
  "Zähler nicht aus der Ferne ablesbar":"Счётчики без дистанционного считывания",
  "Seit 2027 müssen Zähler für Heizung und Warmwasser aus der Ferne ablesbar sein. Sonst darfst du die Heizkosten um 3 % kürzen (§ 5 Abs. 3, § 12 HeizkostenV) – außer die Umrüstung ist technisch nicht möglich oder unverhältnismäßig teuer.":"С 2027 года счётчики отопления и горячей воды должны считываться дистанционно. Иначе расходы на отопление можно уменьшить на 3 % (§ 5 Abs. 3, § 12 HeizkostenV) – кроме случаев, когда переоснащение технически невозможно или несоразмерно дорого.",
  "Zähler fernablesbar":"Дистанционное считывание",
  "Kommt zum Ablesen noch jemand in die Wohnung?":"Для снятия показаний кто-то ещё приходит в квартиру?",
  "Nichts gespeichert – fehlende Berechtigung?":"Ничего не сохранено – нет прав?"
}};

function t(s){
  if(curLang==="de")return s;
  var d=T[curLang];var v=d?d[s]:null;
  return (v==null||v==="")?s:v;
}
/* wie t(), mit Platzhaltern: tf("{0} von {1}", a, b) */
function tf(s){
  var a=arguments;
  return t(s).replace(/\{(\d+)\}/g,function(m,i){var v=a[Number(i)+1];return v==null?"":String(v);});
}
/* Einzahl/Mehrzahl: tn(n,"{0} Art","{0} Arten"[,weitere Werte]).
   Ohne weitere Werte wird n selbst eingesetzt. Russisch braucht das nicht –
   dort stehen Zählungen als „Видов: {0}". */
function tn(n,einz,mehr){
  var rest=Array.prototype.slice.call(arguments,3);
  var args=[Number(n)===1?einz:mehr].concat(rest.length?rest:[n]);
  return tf.apply(null,args);
}
/* Zahlenformat folgt der Sprache; Datum ist in DE und RU gleich (TT.MM.JJJJ) */
function locale(){return curLang==="ru"?"ru-RU":"de-DE";}
function applyLangAttr(){try{document.documentElement.lang=curLang;}catch(e){}}
var ICONS={
  gauge:'<path d="M3.5 15a8.5 8.5 0 1 1 17 0"/><path d="M12 15l4.2-4.6"/><circle cx="12" cy="15" r="1.4"/><path d="M5 19h14"/>',
  doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
  more:'<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  strom:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  wasser:'<path d="M12 3s-6 6.2-6 11a6 6 0 0 0 12 0c0-4.8-6-11-6-11z"/>',
  gas:'<path d="M12 22c4 0 7-2.7 7-7 0-3.5-2.4-6.1-4.2-7.9-.4 2.1-1.6 3.4-2.8 3.9.4-2.9-.6-5.9-3-8-.3 3-2 5.2-3.3 6.9C4.5 11.9 5 13.6 5 15c0 4.3 3 7 7 7z"/>',
  down:'<path d="m6 9 6 6 6-6"/>',right:'<path d="m9 6 6 6-6 6"/>',
  arrow:'<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/>',
  trendUp:'<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  alert:'<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  halb:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
  schere:'<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.4 8.9 20 18"/><path d="M8.4 15.1 20 6"/>',
  rueck:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  refresh:'<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  tool:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  swap:'<path d="M4 7h13l-3-3"/><path d="M20 17H7l3 3"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  house:'<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h14V9"/><path d="M10 20v-5h4v5"/>',
  camera:'<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.3l1.5-2h5.4l1.5 2h1.3A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  sparkles:'<path d="M12 3l1.8 4.9L19 9.7l-5.2 1.8L12 16.4l-1.8-4.9L5 9.7l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'
,
  plus:'<path d="M12 5v14"/><path d="M5 12h14"/>',
  health:'<path d="M19.5 12.6 12 20l-7.5-7.4A4.6 4.6 0 0 1 12 6.3a4.6 4.6 0 0 1 7.5 6.3z"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  download:'<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  extern:'<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  shield:'<path d="M12 3l7.5 3v6c0 4.4-3.1 7.9-7.5 9-4.4-1.1-7.5-4.6-7.5-9V6z"/>',
  folder:'<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2.5h8.5A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z"/>',
  auge:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
  trichter:'<path d="M3.5 5h17l-6.5 7.5V19l-4 2v-8.5z"/>',
  euro:'<path d="M17.5 6.5A6.5 6.5 0 1 0 17.5 17.5"/><path d="M4 10.5h9"/><path d="M4 13.5h9"/>',
  link:'<path d="M10 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M14 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1"/>',
  trash:'<path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/>',
  pencil:'<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/>',
  pin:'<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  share:'<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
  copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
  /* Scanner */
  left:'<path d="m15 6-6 6 6 6"/>',
  links:'<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  bild:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
  blitz:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  crop:'<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  drehen:'<rect x="3" y="10" width="10" height="11" rx="1.5"/><path d="M10 3a8 8 0 0 1 8 8"/><path d="m15 8 3 3 3-3"/>',
  filter:'<path d="m15 4 1.5 3L20 8.5 16.5 10 15 13l-1.5-3L10 8.5 13.5 7z"/><path d="M4 20 12 12"/>',
  rahmen:'<path d="M4 8V5a1 1 0 0 1 1-1h3"/><path d="M16 4h3a1 1 0 0 1 1 1v3"/><path d="M20 16v3a1 1 0 0 1-1 1h-3"/><path d="M8 20H5a1 1 0 0 1-1-1v-3"/>',
  /* 1.30.0 Bildsprache: eigene Linien-Symbole für Inhalte (Quelle werkzeug/bildsprache/symbole.js) */
  auto:'<path d="M5 11.5 6.6 7a2 2 0 0 1 1.9-1.4h7a2 2 0 0 1 1.9 1.4l1.6 4.5"/><rect x="3" y="11.5" width="18" height="6.5" rx="2"/><path d="M6 18v2"/><path d="M18 18v2"/><path d="M6.5 14.8h1.5"/><path d="M16 14.8h1.5"/>',
  handy:'<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  muenzen:'<circle cx="12" cy="12" r="9.5"/><path d="M16.7 8.5a5 5 0 1 0 0 7"/><path d="M6.6 10.3h7"/><path d="M6.6 13.7h7"/>',
  ticket:'<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4z"/><path d="M15 6.5v1.5"/><path d="M15 11.2v1.6"/><path d="M15 16v1.5"/>',
  stempel:'<path d="M9.8 11V8.4a3.2 3.2 0 1 1 4.4 0V11"/><path d="M5.5 11h13a1 1 0 0 1 1 1v3.5h-15V12a1 1 0 0 1 1-1z"/><path d="M5 19.5h14"/>',
  schluessel:'<circle cx="7.5" cy="16.5" r="4"/><path d="m10.4 13.6 9.6-9.6"/><path d="m17.5 6.5 2.5 2.5"/><path d="m14.5 9.5 2.2 2.2"/>',
  haus_geld:'<path d="M2.5 10 10 3.5 17.5 10"/><path d="M4.5 8.5v10a1 1 0 0 0 1 1H12"/><path d="M15.5 8.5v1.5"/><path d="M7.8 19.5v-4.3h3.4v4.3"/><path d="m15.3 21.8 6.6-7.6"/><circle cx="16.4" cy="15.4" r="1.2"/><circle cx="20.8" cy="20.6" r="1.2"/>',
  heizkoerper:'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7.5 6v12"/><path d="M12 6v12"/><path d="M16.5 6v12"/><path d="M6 18v2.5"/><path d="M18 18v2.5"/>',
  fass:'<path d="M6.5 3.5h11"/><path d="M6.5 20.5h11"/><path d="M7.5 3.5C6.4 6 6 9 6 12s.4 6 1.5 8.5"/><path d="M16.5 3.5C17.6 6 18 9 18 12s-.4 6-1.5 8.5"/><path d="M6.2 8.5h11.6"/><path d="M6.2 15.5h11.6"/>',
  gebaeude:'<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7.5h.01"/><path d="M15 7.5h.01"/><path d="M9 11.5h.01"/><path d="M15 11.5h.01"/><path d="M9 15.5h.01"/><path d="M15 15.5h.01"/><path d="M10.5 21v-2.8h3V21"/>',
  kamin:'<path d="M3 12.5 12 5l9 7.5"/><path d="M5 11v9.5h14V11"/><path d="M15.5 7.9V3.5H18V10"/>',
  tonne:'<path d="M4 7.5h16"/><path d="M5.5 7.5 6.5 5a1 1 0 0 1 .9-.6h9.2a1 1 0 0 1 .9.6l1 2.5"/><path d="M5.5 7.5 6.8 18.5h10.4L18.5 7.5"/><circle cx="8.5" cy="20" r="1.5"/><circle cx="15.5" cy="20" r="1.5"/>',
  garage:'<path d="M3 20.5V9.5L12 4l9 5.5v11"/><path d="M7 20.5V12.5h10v8"/><path d="M7 16.5h10"/>',
  kennzeichen:'<rect x="2" y="8" width="20" height="8.5" rx="2"/><path d="M6 8v8.5"/><path d="M9.5 12.25h3"/><path d="M15.5 12.25h3"/>',
  auto_geld:'<path d="M3.5 10.5 4.8 7a1.6 1.6 0 0 1 1.5-1h6.4a1.6 1.6 0 0 1 1.5 1l1.3 3.5"/><path d="M12.5 15.5h-9a1.5 1.5 0 0 1-1.5-1.5v-2a1.5 1.5 0 0 1 1.5-1.5h12"/><path d="M5 15.5v2"/><path d="M5 13h1.2"/><path d="m15.3 21.8 6.6-7.6"/><circle cx="16.4" cy="15.4" r="1.2"/><circle cx="20.8" cy="20.6" r="1.2"/>',
  bahn:'<rect x="5" y="3" width="14" height="14.5" rx="3"/><path d="M5 10.5h14"/><path d="M8.5 14h.01"/><path d="M15.5 14h.01"/><path d="m8 17.5-2 3.5"/><path d="m16 17.5 2 3.5"/>',
  fahrrad:'<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16 9.5 9h6"/><path d="M11 16 9.5 9"/><path d="m11 16 4.5-6.5"/><path d="M5.5 16H11"/><path d="m15.5 9.5 3 6.5"/><path d="M14.5 6.5h2.5"/><path d="M8 9h3"/>',
  schild_person:'<path d="M12 3l7.5 3v6c0 4.4-3.1 7.9-7.5 9-4.4-1.1-7.5-4.6-7.5-9V6z"/><circle cx="12" cy="9.6" r="2"/><path d="M8.6 15.8a3.4 3.4 0 0 1 6.8 0"/>',
  sofa:'<path d="M5.5 11V8a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3"/><path d="M3 13a2 2 0 0 1 4 0v1.5h10V13a2 2 0 0 1 4 0v4a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17z"/><path d="M6 18.5V20"/><path d="M18 18.5V20"/>',
  haus_schild:'<path d="M2.5 10 10 3.5 17.5 10"/><path d="M4.5 8.5v10a1 1 0 0 0 1 1H12"/><path d="M15.5 8.5v1.5"/><path d="M7.8 19.5v-4.3h3.4v4.3"/><path d="M18 12.2l4 1.5v3.1c0 2.5-1.7 4.3-4 5-2.3-.7-4-2.5-4-5v-3.1z"/>',
  auto_schild:'<path d="M3.5 10.5 4.8 7a1.6 1.6 0 0 1 1.5-1h6.4a1.6 1.6 0 0 1 1.5 1l1.3 3.5"/><path d="M12.5 15.5h-9a1.5 1.5 0 0 1-1.5-1.5v-2a1.5 1.5 0 0 1 1.5-1.5h12"/><path d="M5 15.5v2"/><path d="M5 13h1.2"/><path d="M18 12.2l4 1.5v3.1c0 2.5-1.7 4.3-4 5-2.3-.7-4-2.5-4-5v-3.1z"/>',
  waage:'<path d="M12 4v16"/><path d="M8.5 20h7"/><path d="M5 7h14"/><path d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0z"/><path d="M19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
  kreuz:'<path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z"/>',
  zahn:'<path d="M7.5 3.5C5 3.5 3.5 5.5 3.5 8c0 2.4 1.1 3.9 1.7 6.4.5 2.2.9 6.1 2.8 6.1 1.6 0 1.8-3.4 2.6-5 .4-.8.9-1.1 1.4-1.1s1 .3 1.4 1.1c.8 1.6 1 5 2.6 5 1.9 0 2.3-3.9 2.8-6.1.6-2.5 1.7-4 1.7-6.4 0-2.5-1.5-4.5-4-4.5-1.9 0-2.8 1-4.5 1s-2.6-1-4.5-1z"/>',
  koffer_arbeit:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 12.5h18"/><path d="M11 12.5v1.5h2v-1.5"/>',
  pflaster:'<g transform="rotate(-45 12 12)"><rect x="1.8" y="8.2" width="20.4" height="7.6" rx="3.8"/><path d="M8.6 8.2v7.6"/><path d="M15.4 8.2v7.6"/><path d="M11 11h.01"/><path d="M13 13h.01"/></g>',
  herz:'<path d="M12 20s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
  hund:'<path d="M8 5.5h8"/><path d="M8 5.5C5.5 5.5 3 7 3 10.5c0 1.8 1 2.8 2 2.8.8 0 1.5-.6 1.9-1.5"/><path d="M16 5.5c2.5 0 5 1.5 5 5 0 1.8-1 2.8-2 2.8-.8 0-1.5-.6-1.9-1.5"/><path d="M7 9v5.5c0 3 2.2 5 5 5s5-2 5-5V9"/><path d="M10.5 15.5h3l-1.5 1.5z"/><path d="M9.8 11.5h.01"/><path d="M14.2 11.5h.01"/>',
  pfote:'<path d="M8 15.8c0-2.4 1.8-4.3 4-4.3s4 1.9 4 4.3c0 2.2-1.6 3.7-4 3.7s-4-1.5-4-3.7z"/><circle cx="5.2" cy="10.4" r="1.8"/><circle cx="9.3" cy="6.4" r="1.8"/><circle cx="14.7" cy="6.4" r="1.8"/><circle cx="18.8" cy="10.4" r="1.8"/>',
  flugzeug:'<path d="M21 5.2c.6-.9-.3-1.8-1.2-1.2l-3.6 2.7-11-3-1.7 1.6 8.4 4.9-3.4 3.6-3.2-.6-1.3 1.3 3.6 2.1 2.1 3.6 1.3-1.3-.6-3.2 3.6-3.4 4.9 8.4 1.6-1.7-3-11z"/>',
  handy_schild:'<rect x="5" y="2.5" width="9" height="16" rx="2.2"/><path d="M8.5 15.5h2"/><path d="M18 12.2l4 1.5v3.1c0 2.5-1.7 4.3-4 5-2.3-.7-4-2.5-4-5v-3.1z"/>',
  rad_schild:'<circle cx="5.5" cy="15" r="3.5"/><path d="M5.5 15 8.5 9h5"/><path d="M10 15 8.5 9"/><path d="M10 15l3.5-5"/><path d="M5.5 15H10"/><path d="M12.5 6.5h2.5"/><path d="M7.5 9h2.5"/><path d="M13.5 10l1 2"/><path d="M18 12.2l4 1.5v3.1c0 2.5-1.7 4.3-4 5-2.3-.7-4-2.5-4-5v-3.1z"/>',
  schild_mehr:'<path d="M12 3l7.5 3v6c0 4.4-3.1 7.9-7.5 9-4.4-1.1-7.5-4.6-7.5-9V6z"/><path d="M8.6 12h.01"/><path d="M12 12h.01"/><path d="M15.4 12h.01"/>',
  wlan:'<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0"/><path d="M8.8 16a5 5 0 0 1 6.4 0"/><path d="M12 19.5h.01"/>',
  play:'<rect x="2.5" y="4.5" width="19" height="13" rx="2.5"/><path d="M10 8.3v5.4l4.5-2.7z"/><path d="M8 20.5h8"/>',
  note:'<path d="M9 17.5V5.5l11-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/><path d="M9 9.5l11-2"/>',
  zeitung:'<path d="M6 4.5h13a1.5 1.5 0 0 1 1.5 1.5v12a2.5 2.5 0 0 1-2.5 2.5H6"/><path d="M6 4.5V18a2.5 2.5 0 0 1-5 0v-7.5h5"/><path d="M10 8.5h6.5"/><path d="M10 12.5h6.5"/><path d="M10 16.5h4"/>',
  wolke:'<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.7 3.7 3.7 0 0 1-.4 7.3z"/>',
  geldboerse:'<path d="M19 7.5V6a1.5 1.5 0 0 0-1.5-1.5h-12A2.5 2.5 0 0 0 3 7v10.5A2.5 2.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/><path d="M3 7a2.5 2.5 0 0 0 2.5 2.5h13A1.5 1.5 0 0 1 20 11v1"/><path d="M15.5 12h5.5v3h-5.5a1.5 1.5 0 0 1 0-3z"/>',
  karte:'<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19"/><path d="M6.5 14.5h3"/>',
  kurve:'<path d="M3.5 3.5V19a1.5 1.5 0 0 0 1.5 1.5h15.5"/><path d="m7.5 15.5 4-4 3 3 5.5-6.5"/><path d="M16.5 8h3.5v3.5"/>',
  sparschwein:'<path d="M18.5 10.5c-.6-3-3.5-5-7-5-4.1 0-7.5 2.7-7.5 6.3 0 1.9.9 3.6 2.5 4.7V19h3v-1.6c.6.1 1.3.2 2 .2s1.4-.1 2-.2V19h3v-2.6a6 6 0 0 0 1.8-2.4H20.5v-3.5z"/><path d="M10 5.7c.2-1.4 1.3-2.2 2.5-2.2"/><path d="M15 9.5h.01"/>',
  senior:'<circle cx="10" cy="4.5" r="2"/><path d="M10.5 8.5c-1.8.4-3 2-3 4v2.5l2 1.5v4.5"/><path d="M10.5 8.5l2.5 2.5 2.5.5"/><path d="M9.5 15 8 20.5"/><path d="M15.5 11.5h.5a1 1 0 0 1 1 1v8"/>',
  geldschein:'<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5h.01"/><path d="M18 14.5h.01"/>',
  hantel:'<path d="M2.5 10.5v3"/><path d="M21.5 10.5v3"/><rect x="4.5" y="7" width="3.5" height="10" rx="1.2"/><rect x="16" y="7" width="3.5" height="10" rx="1.2"/><path d="M8 12h8"/>',
  ball:'<circle cx="12" cy="12" r="9"/><path d="m12 8.6 3.2 2.3-1.2 3.8h-4l-1.2-3.8z" fill="currentColor"/><path d="M12 8.6V3.2"/><path d="m15.2 10.9 5.1-1.6"/><path d="m14 14.7 3.2 4.4"/><path d="m10 14.7-3.2 4.4"/><path d="M8.8 10.9 3.7 9.3"/>',
  strasse:'<path d="M8.5 3 4 21"/><path d="M15.5 3 20 21"/><path d="M12 4v2.5"/><path d="M12 10.5v3"/><path d="M12 17.5v3"/>',
  fernseher:'<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="m8 3 4 4.5L16 3"/>',
  amt:'<path d="M3 8.5 12 3.5l9 5"/><path d="M4 8.5h16"/><path d="M6 11.5v6"/><path d="M10 11.5v6"/><path d="M14 11.5v6"/><path d="M18 11.5v6"/><path d="M3.5 20.5h17"/>',
  ausweis:'<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8.5" cy="10.8" r="2"/><path d="M5.6 15.6c.6-1.2 1.7-1.8 2.9-1.8s2.3.6 2.9 1.8"/><path d="M14.5 10h4"/><path d="M14.5 13.5h3"/>',
  pass:'<rect x="4.5" y="2.5" width="15" height="19" rx="2"/><circle cx="12" cy="10" r="4.5"/><path d="M7.5 10h9"/><path d="M12 5.5c-1.4 1.2-2.2 2.7-2.2 4.5s.8 3.3 2.2 4.5c1.4-1.2 2.2-2.7 2.2-4.5s-.8-3.3-2.2-4.5z"/><path d="M9.5 18h5"/>',
  fuehrerschein:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M3.2 11.2c2.6-.6 4.6-.7 6.3-.3"/><path d="M20.8 11.2c-2.6-.6-4.6-.7-6.3-.3"/><path d="M12 14.5v6.4"/>',
  vertrag:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 12.5h7"/><path d="M8.5 17.2c.9-1.4 1.6-1.4 2.2 0s1.3 1.4 2.1 0 1.5-1.3 2.2 0"/>',
  beleg:'<path d="M5.5 3.5h13v17l-2.2-1.5-2.1 1.5-2.2-1.5-2.2 1.5-2.1-1.5-2.2 1.5z"/><path d="M9 8.5h6"/><path d="M9 12h6"/><path d="M9 15.5h3.5"/>',
  beleg_haus:'<path d="M5.5 3.5h13v17l-2.2-1.5-2.1 1.5-2.2-1.5-2.2 1.5-2.1-1.5-2.2 1.5z"/><path d="m8.5 10.5 3.5-3 3.5 3"/><path d="M9.5 9.7V14h5V9.7"/>',
  dok_schild:'<path d="M12.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4.5"/><path d="M12.5 3l4.5 4.5V10"/><path d="M12.5 3v4.5H17"/><path d="M8.5 11.5h4"/><path d="M8.5 15h2.5"/><path d="M18 12.2l4 1.5v3.1c0 2.5-1.7 4.3-4 5-2.3-.7-4-2.5-4-5v-3.1z"/>',
  preisschild:'<path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1a1 1 0 0 1 .7.3l7.4 7.4a1 1 0 0 1 0 1.4l-8.1 8.1a1 1 0 0 1-1.4 0l-7.4-7.4a1 1 0 0 1-.3-.7z"/><circle cx="8" cy="8" r="1.5"/>',
  brief:'<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  eimer:'<path d="M4.5 9h15l-1.6 10.7a1.5 1.5 0 0 1-1.5 1.3H7.6a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M5.5 9a6.5 5.5 0 0 1 13 0"/><path d="M8 13h8"/>',
  baum:'<path d="M12 21v-5.5"/><path d="M12 15.5h-4a4 4 0 0 1-1.2-7.8 5.3 5.3 0 0 1 10.4 0 4 4 0 0 1-1.2 7.8z"/><path d="m12 18 2.5-2"/>',
  aufzug:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m9 9.5 3-3 3 3"/><path d="m9 14.5 3 3 3-3"/>',
  birne:'<path d="M9 18h6"/><path d="M10 21h4"/><path d="M8.6 14.6C7.1 13.5 6 11.7 6 9.6a6 6 0 0 1 12 0c0 2.1-1.1 3.9-2.6 5-.6.5-.9 1.1-.9 1.9v1.5h-5v-1.5c0-.8-.3-1.4-.9-1.9z"/>',
  besen:'<path d="M12 2.5V12"/><rect x="5" y="12" width="14" height="4" rx="1.2"/><path d="M6.5 16v4.5"/><path d="M10 16v4.5"/><path d="M14 16v4.5"/><path d="M17.5 16v4.5"/>',
  antenne:'<path d="M12 12v9"/><circle cx="12" cy="10" r="2"/><path d="M8.2 6.2a5.4 5.4 0 0 0 0 7.6"/><path d="M15.8 6.2a5.4 5.4 0 0 1 0 7.6"/><path d="M5.3 3.3a9.5 9.5 0 0 0 0 13.4"/><path d="M18.7 3.3a9.5 9.5 0 0 1 0 13.4"/>',
  waschmaschine:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 7.5h16"/><path d="M7.5 5h.01"/><path d="M10.5 5h.01"/><circle cx="12" cy="14" r="4.3"/>',
  verbot:'<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  stethoskop:'<path d="M5 3.5V8a4.5 4.5 0 0 0 9 0V3.5"/><path d="M9.5 12.5V15a4.5 4.5 0 0 0 9 0v-1"/><circle cx="18.5" cy="11.5" r="2.5"/>',
  zahnspange:'<path d="M7.5 3.5C5 3.5 3.5 5.5 3.5 8c0 2.4 1.1 3.9 1.7 6.4.5 2.2.9 6.1 2.8 6.1 1.6 0 1.8-3.4 2.6-5 .4-.8.9-1.1 1.4-1.1s1 .3 1.4 1.1c.8 1.6 1 5 2.6 5 1.9 0 2.3-3.9 2.8-6.1.6-2.5 1.7-4 1.7-6.4 0-2.5-1.5-4.5-4-4.5-1.9 0-2.8 1-4.5 1s-2.6-1-4.5-1z"/><path d="M4 9.5h16"/><rect x="10.5" y="8" width="3" height="3" rx=".5"/>',
  brille:'<circle cx="6.5" cy="14" r="3.5"/><circle cx="17.5" cy="14" r="3.5"/><path d="M10 14c.6-.7 1.3-1 2-1s1.4.3 2 1"/><path d="M3 14 4.5 7.5"/><path d="M21 14l-1.5-6.5"/>',
  knochen:'<path transform="rotate(-45 12 12)" d="M8.01 10H15.99A2.9 2.9 0 1 1 19.86 12A2.9 2.9 0 1 1 15.99 14H8.01A2.9 2.9 0 1 1 4.14 12A2.9 2.9 0 1 1 8.01 10z"/>',
  flasche:'<rect x="7" y="9" width="10" height="12" rx="2"/><path d="M10 9V6.5h4V9"/><path d="M12 6.5V4h3"/><path d="M10 14h4"/>',
  ohr:'<path d="M6.5 9a5.5 5.5 0 0 1 11 0c0 3.2-2.6 4.1-3.2 6.6-.5 2.3-1.6 4.4-4 4.4A3.3 3.3 0 0 1 7 16.7"/><path d="M10 9.5a2 2 0 0 1 4 0c0 1.3-1 1.7-1.6 2.5"/>',
  venus:'<circle cx="12" cy="9" r="5.5"/><path d="M12 14.5v7"/><path d="M9 18.5h6"/>',
  niere:'<path d="M14.5 3.5c-3.6 0-6.5 3.8-6.5 8.5s2.9 8.5 6.5 8.5c2.4 0 4-1.7 4-4 0-1.6-1.2-2.4-1.2-4.5s1.2-2.9 1.2-4.5c0-2.3-1.6-4-4-4z"/><path d="M8.3 12H5.5v8.5"/>',
  gehirn:'<path d="M12 4.5V20"/><path d="M12 6a3 3 0 0 0-5.6-1.5A3.3 3.3 0 0 0 4 9.7a3.4 3.4 0 0 0 .7 5.3A3.2 3.2 0 0 0 8.5 19.5c1.6.4 3.5-.2 3.5-2"/><path d="M12 6a3 3 0 0 1 5.6-1.5A3.3 3.3 0 0 1 20 9.7a3.4 3.4 0 0 1-.7 5.3 3.2 3.2 0 0 1-3.8 4.5c-1.6.4-3.5-.2-3.5-2"/><path d="M7.5 9.5c1.2 0 2 .8 2 2"/><path d="M16.5 9.5c-1.2 0-2 .8-2 2"/>',
  herz_puls:'<path d="M12 20s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 6.8a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/><path d="M6.5 12.5h3l1.3-2.5 2 4.5 1.4-2h3.3"/>',
  roentgen:'<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M12 7v10"/><path d="M8 9.5h8"/><path d="M8.5 12.5h7"/><path d="M9 15.5h6"/>',
  teddy:'<path d="M7.7 7.4a2.6 2.6 0 1 1 3.3-2.2"/><path d="M16.3 7.4A2.6 2.6 0 1 0 13 5.2"/><circle cx="12" cy="13" r="7"/><path d="M10.2 16.2a2.4 2 0 1 0 3.6 0"/><path d="M9.5 11.5h.01"/><path d="M14.5 11.5h.01"/><path d="M12 15.6h.01"/>',
  sprechblasen:'<path d="M3 5.5A1.5 1.5 0 0 1 4.5 4h9A1.5 1.5 0 0 1 15 5.5v5.5a1.5 1.5 0 0 1-1.5 1.5H8l-3.5 3v-3A1.5 1.5 0 0 1 3 11z"/><path d="M15 9h4.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 1-1.5 1.5v3l-3.5-3h-5.5A1.5 1.5 0 0 1 9 16v-1"/>',
  bewegung:'<circle cx="12" cy="4.5" r="2"/><path d="M5 7.5l4 2h6l4-2"/><path d="M9 9.5l.5 5-2.5 6"/><path d="M15 9.5l-.5 5 2.5 6"/><path d="M9.5 14.5h5"/>',
  kapsel:'<path d="M10.5 20.5a5 5 0 0 1-7-7l6-6a5 5 0 0 1 7 7z"/><path d="m8.5 8.5 7 7"/>',
  kolben:'<path d="M9 3h6"/><path d="M10 3v6L4.6 18.9A1.5 1.5 0 0 0 5.9 21h12.2a1.5 1.5 0 0 0 1.3-2.1L14 9V3"/><path d="M7.3 15h9.4"/>',
  klinik:'<path d="M4 21V8.5A1.5 1.5 0 0 1 5.5 7H8V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V7h2.5A1.5 1.5 0 0 1 20 8.5V21"/><path d="M2.5 21h19"/><path d="M12 6v4.5"/><path d="M9.8 8.2h4.4"/><path d="M10 21v-4h4v4"/>',
  klemmbrett:'<path d="M9 4.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-13a2 2 0 0 0-2-2h-2"/><rect x="9" y="2.5" width="6" height="4" rx="1"/><path d="M9 12h6"/><path d="M9 16h4"/>',
  attest:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="m8.8 14.2 2.2 2.2 4.2-4.6"/>',
  weiter:'<circle cx="12" cy="12" r="9"/><path d="M7.5 12h9"/><path d="m13 8.5 3.5 3.5-3.5 3.5"/>',
  spritze:'<g transform="rotate(-45 12 12)"><path d="M2.5 9.5v5"/><path d="M2.5 12h3.5"/><rect x="6" y="9.5" width="10" height="5" rx="1"/><path d="M9.5 9.5v2.2"/><path d="M12.5 9.5v2.2"/><path d="M16 12h5.5"/></g>',
  kiste:'<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M4.5 9v9.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 13h4"/>',
  sanduhr:'<path d="M6 3h12"/><path d="M6 21h12"/><path d="M7 3v2.5c0 2.4 2.2 4.1 5 6.5 2.8-2.4 5-4.1 5-6.5V3"/><path d="M7 21v-2.5c0-2.4 2.2-4.1 5-6.5 2.8 2.4 5 4.1 5 6.5V21"/>',
  ueberspringen:'<path d="m5 5 7 7-7 7"/><path d="m12 5 7 7-7 7"/>',
  klammer:'<path d="m20 11.5-8.3 8.3a5 5 0 0 1-7-7l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7"/>'
};

/* ================= Kleine Helfer ================= */
function $(s,r){return (r||document).querySelector(s);}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function ic(n,s,cls){return '<svg class="ico'+(cls?" "+cls:"")+'" width="'+(s||20)+'" height="'+(s||20)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(ICONS[n]||"")+'</svg>';}
/* Inhalts-Symbol (1.30.0): Vertragsart, Dokumenttyp, Fachrichtung … – die Größe kommt aus der Kachel (.sym) */
function sym(n,s){return ic(n,s,"sym");}
function fehlerText(e){if(!e)return t("Unbekannter Fehler");if(typeof e==="string")return e;return e.message||e.error_description||e.msg||JSON.stringify(e);}
function errMsg(e){
  var m=fehlerText(e);
  /* Merken für toast(): eine Fehlermeldung, die genau diesen Text zeigt, wird gemeldet (fehlerMelden) */
  if(e&&typeof e==="object")FEHLER_ZULETZT=e.erwartet?null:{m:m,am:Date.now(),e:e};
  return m;
}
/* ================= Fehler melden (1.34.0) =================
   Unerwartete Ausnahmen, Fehlerkarten und gescheiterte Lese-/Schreibzugriffe landen gedrosselt in
   butler.error_log (RLS: nur ins eigene Haus); die Zentrale zeigt sie unter Ereignisse › Fehler.
   Gemeldet werden Ort, Ansicht, Version, Gerät und die technische Meldung – keine Inhalte, keine Suchbegriffe.
   Erwartetes zählt nicht: Hinweise an der Eingabe (hinweisFehler), Rechte-Codes wie last_admin, Netzausfall. */
var FEHLER_GEMELDET={},FEHLER_ANZAHL=0,FEHLER_ZULETZT=null;
var FEHLER_ERWARTET=/last_admin|last_household|not_admin|cannot_remove_self|invalid_or_expired|not.a.member|invalid login|email not confirmed|already (been )?registered|rate limit|too many|failed to fetch|networkerror|load failed|network request failed|abort/i;
function hinweisFehler(txt){var e=new Error(txt);e.erwartet=true;return e;}
function fehlerMelden(ort,e){
  try{
    if(!me||!HH||!HH.id||navigator.onLine===false||e==null||e===""||e.erwartet)return;
    var m=String(fehlerText(e)).replace(/\s+/g," ").trim();
    if(!m||m==="Script error."||FEHLER_ERWARTET.test(m))return;
    var schluessel=ort+"|"+m.slice(0,160);
    if(FEHLER_GEMELDET[schluessel]||FEHLER_ANZAHL>=10)return;
    FEHLER_GEMELDET[schluessel]=1;FEHLER_ANZAHL++;
    var ansicht=String(location.hash||"").replace(/^#\/?/,"").split(/[?&]/)[0]||"start";
    var ua=navigator.userAgent||"",geraet=(/; wv\)/.test(ua)?"App":"Browser")+" "+(/iPhone|iPad/.test(ua)?"iOS":/Android/.test(ua)?"Android":/Windows/.test(ua)?"Windows":/Mac OS X/.test(ua)?"Mac":"");
    var st=String((e&&e.stack)||""),zl=st.match(/:(\d+):\d+/),fn=st.match(/at ([\w$.]+) \(|^([\w$.]+)@/m);
    var wo=zl?" · "+((fn&&(fn[1]||fn[2]))||"?")+":"+zl[1]:"";
    /* fehlerpfade: bewusst – scheitert die Meldung selbst, wird das nicht wieder gemeldet (sonst Schleife) */
    sb.from("error_log").insert({household_id:HH.id,user_email:me.email||null,
      context:(ort+" · "+ansicht+" · "+APP_VERSION+" · "+geraet.trim()+wo).slice(0,200),message:m.slice(0,500)
    }).then(function(){},function(){});
  }catch(_){}
}
/* Zeigt eine Anzeige (Kurzmeldung, Scanner, Ergebnisliste) einen eben aufgetretenen technischen Fehler (errMsg),
   wird er gemeldet. Eingabe-Hinweise und übersetzte Rechte-Codes (hausFehler) enthalten ihn nicht und bleiben still. */
function fehlerAngezeigt(ort,txt){
  var fz=FEHLER_ZULETZT;
  if(fz&&Date.now()-fz.am<5000&&fz.m&&String(txt).indexOf(fz.m)>=0){FEHLER_ZULETZT=null;fehlerMelden(ort,{message:String(txt),stack:fz.e&&fz.e.stack});}
}
/* Schreibzugriff nebenbei (Aufräumen, Merker, Suchtext): Ein Fehlschlag hält nichts auf, wird aber gemeldet */
async function nebenbei(ort,anfrage){
  try{var r=await anfrage();if(r&&r.error)fehlerMelden(ort,r.error);return r;}
  catch(e){fehlerMelden(ort,e);return {error:e};}
}
window.addEventListener("error",function(ev){if(ev&&ev.error)fehlerMelden("Ausnahme",ev.error);});
window.addEventListener("unhandledrejection",function(ev){fehlerMelden("Ausnahme",ev&&ev.reason);});
/* Zahl aus Eingabe oder Datenbank. Versteht „9,90", „9.90", „1.234,56", „12,50 €"
   und „65.000" (deutscher Tausenderpunkt). „0.086" bleibt 0,086. */
function numOrNull(v){
  if(v==null||v==="")return null;
  if(typeof v==="number")return isNaN(v)?null:v;
  var s=String(v).replace(/[€\s\u00a0]/g,"");
  if(!s)return null;
  if(/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(s))s=s.replace(/,/g,"");   /* 1,234.56 – englische Schreibweise (1.37.0) */
  else if(s.indexOf(",")>=0){if(s.lastIndexOf(".")>s.indexOf(","))return null;s=s.replace(/\./g,"").replace(",",".");}
  else if(/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s))s=s.replace(/\./g,"");
  /* nur Ziffern: „1e5“ oder „0x10“ sind Tippfehler, keine Beträge */
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)?Number(s):null;
}

/* ---- Geld & Zahlen ---- */
function eur(n){if(n==null||isNaN(n))return "–";return Number(n).toLocaleString(locale(),{style:"currency",currency:"EUR",maximumFractionDigits:2});}
function eur0(n){if(n==null||isNaN(n))return "–";return Number(n).toLocaleString(locale(),{style:"currency",currency:"EUR",maximumFractionDigits:0});}
function num(n,d){if(n==null||isNaN(n))return "–";return Number(n).toLocaleString(locale(),{maximumFractionDigits:(d==null?2:d)});}

/* ---- Datum ---- */
function todayISOvon(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function todayISO(){return todayISOvon(new Date());}
function istIsoDatum(s){s=String(s==null?"":s).slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;var d=new Date(s+"T00:00:00Z");return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;}
function isoOderNull(s){return istIsoDatum(s)?String(s).slice(0,10):null;}
/* Datum als TT.MM.JJJJ; was kein ISO-Datum ist, kommt ohne HTML-Sonderzeichen zurück */
function fmtDate(iso){if(!iso)return "–";var s=String(iso);if(!istIsoDatum(s))return s.replace(/[<>"'&]/g,"");var p=s.slice(0,10).split("-");return p[2]+"."+p[1]+"."+p[0];}
/* Monate addieren; Bruchteile als 30-Tage-Schritte. Monatsende wird geklemmt. */
function addMonthsISO(iso,months){
  var p=String(iso).slice(0,10).split("-").map(Number);
  var whole=Math.trunc(months),days=Math.round((months-whole)*30);
  var d=new Date(Date.UTC(p[0],p[1]-1+whole,p[2]));
  if(d.getUTCDate()!==p[2])d=new Date(Date.UTC(p[0],p[1]+whole,0)); /* Monatsende geklemmt */
  if(days)d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
function daysUntil(iso){
  if(!istIsoDatum(iso))return null;   /* kein Datum → keine Tage (statt NaN) */
  var heute=new Date(todayISO()+"T00:00:00Z"),ziel=new Date(String(iso).slice(0,10)+"T00:00:00Z");
  return Math.round((ziel-heute)/86400000);
}
function tageTxt(n){
  if(n==null)return "–";
  if(n===-1)return t("gestern");
  if(n<0)return tf("vor {0} Tagen",Math.abs(n));
  if(n===0)return t("heute");
  if(n===1)return t("morgen");
  return tf("in {0} Tagen",n);
}

/* ---- Ampel ---- */
function ampel(days){return days==null?"gray":(days<=30?"red":(days<=90?"amber":"green"));}

/* ================= Fristenlogik =================
   Laufzeitende = letzter Vertragstag: Beginn 01.01. + 12 Monate → 31.12.
   (§ 187 Abs. 2, § 188 Abs. 2/3 BGB; fehlt der Kalendertag im Zielmonat → Monatsletzter).
   Letzter Kündigungstag = Ende minus Kündigungsfrist; endet der Vertrag am
   Monatsletzten, ist es der Monatsletzte davor (Ende 30.04. → 31.03.).
   Fenster verpasst → in Verlängerungsschritten weiterrechnen.
   Monatlich kündbar nach der Mindestlaufzeit nur, wo das Gesetz es vorschreibt:
   TKG § 56 (Internet, Mobilfunk) und § 309 Nr. 9 BGB für Abos/Dienstleistungen
   ab 1.3.2022 (auch Strom- und Gaslieferverträge) – NICHT für Versicherungen, Miete, Kredite. Im Zweifel
   lieber erinnern als schweigen.
   Liefert {kind, level, end, lastDay, days, label, sub}. */
var NEUES_RECHT_TKG={internet:1,mobilfunk:1};
var NEUES_RECHT_BGB={streaming_video:1,streaming_musik:1,presse:1,cloud:1,fitness:1,oepnv:1,heizungswartung:1,strom:1,gas:1};
function neuesRechtGilt(c){
  var k=(c&&c.art)||"sonstiges";
  if(NEUES_RECHT_TKG[k])return true;
  return !!(NEUES_RECHT_BGB[k]&&c.vertragsstart&&c.vertragsstart>=NEUES_RECHT_AB);
}
function isoAusUTC(d){return d.toISOString().slice(0,10);}
function monatsLetzter(j,m0){return new Date(Date.UTC(j,m0+1,0)).getUTCDate();}
/* Letzter Tag einer Laufzeit von m ganzen Monaten ab Beginn (Beginn zählt mit) */
function laufzeitEnde(start,m){
  var p=String(start).slice(0,10).split("-").map(Number),m0=p[1]-1+m;
  var tage=monatsLetzter(p[0],m0);
  if(p[2]>tage)return isoAusUTC(new Date(Date.UTC(p[0],m0,tage)));
  return isoAusUTC(new Date(Date.UTC(p[0],m0,p[2]-1)));
}
/* Bis wann muss die Kündigung spätestens zugehen? kf in Monaten, ,5 = 2 Wochen */
function kuendigungBis(ende,kf){
  var p=String(ende).slice(0,10).split("-").map(Number);
  var ganz=Math.floor(kf),rest=kf-ganz,m0=p[1]-1-ganz;
  var amEnde=p[2]===monatsLetzter(p[0],p[1]-1);
  var tag=amEnde?monatsLetzter(p[0],m0):Math.min(p[2],monatsLetzter(p[0],m0));
  var d=new Date(Date.UTC(p[0],m0,tag));
  if(rest>0)d.setUTCDate(d.getUTCDate()-Math.round(rest*28));
  return isoAusUTC(d);
}
/* Lebenslauf: kommend (Beginn in der Zukunft), laufend, gekuendigt (läuft noch bis gekuendigt_zum),
   beendet (Archiv: als beendet markiert oder Kündigungsdatum vorbei) – berechnet, nichts wird umgeschrieben */
function vertragPhase(c,heute){
  if(!c)return "beendet";heute=heute||todayISO();
  if(c.status==="beendet")return "beendet";
  if(c.status==="gekuendigt")return (c.gekuendigt_zum&&String(c.gekuendigt_zum).slice(0,10)<heute)?"beendet":"gekuendigt";
  if(istIsoDatum(c.vertragsstart)&&String(c.vertragsstart).slice(0,10)>heute)return "kommend";
  return "laufend";
}
function imArchiv(c){return vertragPhase(c)==="beendet";}
/* Zählt heute zu den laufenden Kosten: läuft, oder gekündigt mit bekanntem Ende, das noch nicht erreicht ist */
function zaehltJetzt(c){var ph=vertragPhase(c);return ph==="laufend"||(ph==="gekuendigt"&&!!c.gekuendigt_zum);}
/* „Kündbar zum“ (1.36.0, details.kuendbar_zum): leer = Ende des Vertragsjahres, "jahresende" oder ein Stichtag (ISO,
   gilt jedes Jahr). Wo das Gesetz monatliches Kündigen vorschreibt, zählt es nicht. */
function hatKuendbarZum(k){k=k||"sonstiges";return grundfeld(k,"vl")&&!NEUES_RECHT_TKG[k]&&!NEUES_RECHT_BGB[k];}
function kuendbarZum(c){
  var z=c&&c.details?c.details.kuendbar_zum:null;
  if(!z||!hatKuendbarZum(c.art)||neuesRechtGilt(c))return null;
  return z==="jahresende"?"2000-12-31":isoOderNull(z);
}
function kuendbarZumText(c){
  var z=c&&c.details?c.details.kuendbar_zum:null;if(!kuendbarZum(c))return "";
  return z==="jahresende"?t("Jahresende (31.12.)"):fmtDate(z).slice(0,6);
}
/* Stichtag n Monate weiter; ein Monatsletzter bleibt Monatsletzter */
function stichtagPlus(iso,n){
  var p=String(iso).split("-").map(Number),m0=p[1]-1+n,tage=monatsLetzter(p[0],m0);
  return isoAusUTC(new Date(Date.UTC(p[0],m0,p[2]===monatsLetzter(p[0],p[1]-1)?tage:Math.min(p[2],tage))));
}
/* Kündigungsfrist in Monaten; nicht eingetragen → die übliche der Art (angenommen). Bei Miete und Garage sind drei Monate
   die gesetzliche Frist (§§ 573c, 580a BGB), bei monatlicher Verlängerung ist es ein Monat. */
function kfVon(c,monatlich){
  var kf=numOrNull(c.kuendigungsfrist_monate),typ=artProfil(c.art).typ||{},miete=istMiete(c.art);
  if(kf!=null)return {kf:kf,angenommen:false};
  return {kf:(miete||!monatlich)&&typ.kf!=null?typ.kf:1,angenommen:!miete};
}
function istMiete(k){return k==="miete"||k==="garage";}
function angenommenTxt(kf){return tf("angenommen: {0}",fristTxt(kf));}
/* Miete: bis zum 3. Werktag zählt der laufende Monat noch mit, Ende ist immer ein Monatsletzter */
function mietEnde(heute,kf){
  var p=heute.split("-").map(Number),werktage=0;
  for(var i=1;i<p[2];i++){
    var frei=new Date(Date.UTC(p[0],p[1]-1,i)).getUTCDay()===0||(i===1&&(p[1]===1||p[1]===5))||(i===3&&p[1]===10);
    if(!frei)werktage++;
  }
  return isoAusUTC(new Date(Date.UTC(p[0],p[1]-1+Math.ceil(kf)+(werktage<3?0:1),0)));
}
function fristInfo(c){
  var ph=vertragPhase(c);
  if(ph==="beendet")return {kind:"beendet",level:"gray",label:c.status==="gekuendigt"&&c.gekuendigt_zum?tf("Beendet am {0}",fmtDate(c.gekuendigt_zum)):t("Beendet"),sub:t("Im Archiv")};
  if(ph==="gekuendigt"){var rest=c.gekuendigt_zum?daysUntil(c.gekuendigt_zum):null;
    return {kind:"gekuendigt",level:"gray",label:c.gekuendigt_zum?tf("Gekündigt zum {0}",fmtDate(c.gekuendigt_zum)):t("Gekündigt"),
      sub:rest==null?"":(rest<=0?t("endet heute"):tn(rest,"endet morgen","endet in {0} Tagen"))};}
  if(ph==="kommend")return {kind:"kommend",level:"blue",label:tf("Beginnt am {0}",fmtDate(c.vertragsstart)),sub:""};
  if(!hatFristen(c.art))return {kind:"keine",level:"gray",label:"",sub:""};
  var ml=numOrNull(c.mindestlaufzeit_monate),kf=numOrNull(c.kuendigungsfrist_monate),ang=null,vl=grundfeld(c.art||"sonstiges","vl")?numOrNull(c.verlaengerung_monate):null;
  if(ml==null&&istMiete(c.art))ml=0;   /* Mietverträge ohne Laufzeit sind unbefristet */
  var neu=neuesRechtGilt(c),anker=kuendbarZum(c),jahresweise=!!(ARTEN[c.art]&&ARTEN[c.art].g==="vers"&&c.art!=="kranken");
  /* Schritt der Verlängerung (1.36.0): „0 Monate Mindestlaufzeit“ heißt nicht „jederzeit kündbar“. Verlängert sich der
     Vertrag um mehr als einen Monat, geht es nur zu diesen Terminen; Versicherungen ohne Angabe laufen jahresweise. */
  var schritt=neu?1:(vl==null?(ml===0&&!jahresweise&&!anker?1:12):Math.max(1,Math.round(vl)));
  if(anker&&schritt<=1)schritt=12;
  if(!anker&&((ml===0&&schritt<=1)||(ml==null&&vl===1))){
    var f=kfVon(c,true);
    return {kind:"flex",level:"green",label:t("Jederzeit kündbar"),sub:f.angenommen?t("Kündigungsfrist")+" "+angenommenTxt(f.kf):tf("Kündigungsfrist {0}",fristTxt(f.kf))};
  }
  if(anker&&ml==null)ml=0;
  /* Unmögliche Werte (alte Daten, KI) nicht hochrechnen – sonst RangeError in Date */
  if((!istIsoDatum(c.vertragsstart)&&!(anker&&ml===0))||ml==null||ml<0||ml>600||(kf!=null&&(kf<0||kf>120))||(vl!=null&&(vl<0||vl>600))){
    return {kind:"unbekannt",level:"gray",label:t("Fristen unbekannt"),
            sub:t("Vertragsbeginn und Laufzeit ergänzen, dann rechnet All-Home.")};
  }
  if(kf==null){var kv0=kfVon(c);kf=kv0.kf;if(kv0.angenommen)ang=neu?Math.min(kf,1):kf;}
  ml=Math.round(ml);
  var heute=todayISO(),effKf=neu?Math.min(kf,1):kf,n=0,ende;
  var ersteEnde=istIsoDatum(c.vertragsstart)?laufzeitEnde(c.vertragsstart,ml):null;
  function fest(e,verl){
    var ld=kuendigungBis(e,verl?effKf:kf),d=daysUntil(ld);
    return {kind:"fest",level:ampel(d),end:e,lastDay:ld,days:d,angenommen:ang,label:tf("Kündbar zum {0}",fmtDate(e)),
            sub:tf("Letzter Kündigungstag: {0} ({1})",fmtDate(ld),tageTxt(d))+(verl?" · "+tf("verlängert sich um {0} Monate",schritt):"")+
              (ang!=null?" · "+t("Kündigungsfrist")+" "+angenommenTxt(ang):"")};
  }
  if(anker){
    /* Erster Stichtag nach der Mindestlaufzeit, dessen Kündigungstag noch nicht vorbei ist */
    var m=Math.floor((Number(heute.slice(0,4))-1-Number(anker.slice(0,4)))*12/schritt)*schritt;
    ende=stichtagPlus(anker,m);
    while((ende<heute||(ersteEnde&&ende<ersteEnde)||kuendigungBis(ende,effKf)<heute)&&n<1200){n++;ende=stichtagPlus(anker,m+n*schritt);}
    return fest(ende,true);
  }
  if(heute<=kuendigungBis(ersteEnde,kf))return fest(ersteEnde,false);
  /* Erstlaufzeit vorbei → Verlängerungsphase */
  if(schritt<=1){
    return {kind:"flex",level:"green",label:t("Jederzeit kündbar"),
            sub:(ang!=null?t("Kündigungsfrist")+" "+angenommenTxt(effKf):tf("Kündigungsfrist {0}",fristTxt(effKf)))+(neu?" · "+t("nach neuem Recht monatlich kündbar"):"")};
  }
  ende=ersteEnde;
  while(kuendigungBis(ende,effKf)<heute&&n<600){n++;ende=laufzeitEnde(c.vertragsstart,ml+n*schritt);}
  return fest(ende,true);
}
function terminInfo(c){
  var a=artInfo(c.art||"sonstiges"),w=terminDatum(c,a);
  if(!w)return null;
  var d=daysUntil(w);
  return {days:d,level:ampel(d),label:terminWas(c,a)+": "+fmtDate(w),sub:d==null?"":tageTxt(d)};
}
/* Pflichttermin eines Vertrags (HU, Wartung, Ausweis). Führerschein ohne „Gültig bis“: aus dem Ausstellungsdatum (1.37.0) */
function terminDatum(c,a){
  a=a||artInfo(c.art||"sonstiges");var d=(c&&c.details)||{};
  if(!a.termin)return null;
  return d[a.termin.k]||(a.key==="fuehrerschein"?umtauschFrist(d.ausgestellt_am):null)||null;
}
function terminWas(c,a){
  var am=((c&&c.details)||{}).ausgestellt_am;
  return t(a.key==="fuehrerschein"&&istIsoDatum(am)&&am>=FS_NEU?"Läuft ab":a.termin.l);
}
/* Pflichtumtausch nach dem Ausstellungsdatum (Anlage 8e FeV); ab 19.01.2013 ausgestellte gelten 15 Jahre (§ 24a FeV).
   Vor 1999 ausgestellte: Für alle ab 1953 Geborenen ist die letzte Frist am 19.01.2025 abgelaufen.
   Vor 1953 Geborene haben bis 19.01.2033 Zeit – dann „Gültig bis“ von Hand eintragen, das geht vor. */
var FS_NEU="2013-01-19";
function umtauschFrist(iso){
  if(!istIsoDatum(iso))return null;
  iso=String(iso).slice(0,10);
  if(iso>=FS_NEU)return laufzeitEnde(iso,180);
  var j=Number(iso.slice(0,4));
  return (j<1999?2025:j<=2001?2026:j<=2004?2027:j<=2007?2028:j<=2011?j+21:2033)+"-01-19";
}
/* Ausweise melden sich zweimal: 6 Monate vorher (so lange Restgültigkeit verlangen viele Länder) und 8 Wochen vorher
   (so lange kann ein neuer Pass dauern). Zwei Schlüssel, damit „Erledigt“ beim ersten Mal das zweite nicht schluckt.
   Liefert 0 = noch nicht, 1 = ab 6 Monaten, 2 = ab 8 Wochen; null = kein Ausweis. */
var AUSWEIS_TAGE=56;
function ausweisStufe(art,dt){
  if(!AUSWEIS_ARTEN[art])return null;
  if(daysUntil(dt)<=AUSWEIS_TAGE)return 2;
  return todayISO()>=addMonthsISO(dt,-6)?1:0;
}
function fristTxt(m){
  m=numOrNull(m);
  if(m==null)return t("unbekannt");
  if(m===0.5)return t("2 Wochen");
  if(m===1)return t("1 Monat");
  if(m<1)return tn(Math.round(m*28),"{0} Tag","{0} Tage");
  return tn(m,"{0} Monat","{0} Monate");
}
var INTERVALL_JE={monatlich:"/ Monat",vierteljaehrlich:"/ Quartal",halbjaehrlich:"/ Halbjahr",jaehrlich:"/ Jahr"};
function betragJe(b,iv){return eur(b)+" "+(INTERVALL_JE[iv]?t(INTERVALL_JE[iv]):ivLabel(iv));}
/* Zahlenfeld: 666,10 statt 666,1; ganze Beträge und mehr als zwei Nachkommastellen bleiben, wie sie sind */
function centFeld(x){var n=numOrNull(x);return n==null||n%1===0||Math.abs(n*100-Math.round(n*100))>1e-6?x:n.toFixed(2);}
function ivLabel(k){return INTERVALL_LABEL[k]?t(INTERVALL_LABEL[k]):"?";}
/* Monatskosten eines Vertrags (einmalige Zahlungen zählen nicht als laufend) */
function monatskosten(c){
  if(c.kosten==null||!zaehltJetzt(c))return 0;
  var m=INTERVALL[c.kosten_intervall];
  if(!m)return 0;
  return Number(c.kosten)/m;
}

/* Was der Vertrag im Monat kostet oder kosten wird: auch vor dem Beginn (1.40.2). Nur zum Anzeigen, Summen rechnen mit monatskosten */
function monatsBetrag(c){return monatskosten(c)||(vertragPhase(c)==="kommend"?preisMonat(c.kosten,c.kosten_intervall):0)||0;}

/* ================= Preisverlauf (1.37.0) =================
   Ändert sich der Betrag, merkt sich details.preise den alten: {bis: letzter Tag, kosten, intervall}, ältester zuerst.
   Strom, Gas und Wasser aus AllTrack haben ihren Verlauf dort. */
function preisMonat(k,iv){var n=numOrNull(k),m=INTERVALL[iv||"monatlich"];return n==null||!m?null:n/m;}
/* Ist der Betrag ein anderer? Gleicher Preis in anderem Rhythmus (120 im Jahr statt 10 im Monat) zählt nicht */
function preisAnders(c,kosten,iv){
  var alt=c?preisMonat(c.kosten,c.kosten_intervall):null,neu=preisMonat(kosten,iv);
  return alt!=null&&neu!=null&&Math.abs(alt-neu)>=0.005;
}
function preisListe(c){
  var l=c&&c.details&&c.details.preise;
  return (Array.isArray(l)?l:[]).filter(function(p){return p&&istIsoDatum(p.bis)&&numOrNull(p.kosten)!=null;})
    .sort(function(a,b){return a.bis<b.bis?-1:(a.bis>b.bis?1:0);});
}
/* det mit dem alten Preis, gültig bis zum Tag vor „ab“. Galt der alte nie (vor Vertragsbeginn oder vor dem letzten Wechsel), bleibt alles */
function preisMerken(c,det,kosten,iv,ab){
  det=Object.assign({},det||{});
  if(!istIsoDatum(ab)||!preisAnders(c,kosten,iv))return det;
  if(istIsoDatum(c.vertragsstart)&&ab<=String(c.vertragsstart).slice(0,10))return det;
  var bis=plusTage(String(ab).slice(0,10),-1),l=preisListe(c);
  if(l.length&&l[l.length-1].bis>=bis)return det;
  det.preise=l.concat([{bis:bis,kosten:numOrNull(c.kosten),intervall:c.kosten_intervall||"monatlich"}]).slice(-30);
  return det;
}
function preisProzent(alt,neu){return alt>0&&neu!=null?(neu-alt)/alt:null;}
function preisProzentHtml(p){return p==null||Math.abs(p)<0.0005?"":' <span class="pvp '+(p>0?"rauf":"runter")+'">'+prozent(p,1)+'</span>';}
function preisVerlaufHtml(c){
  var l=preisListe(c);if(!l.length||c.kosten==null)return "";
  var r=l.map(function(p,i){return {von:i?plusTage(l[i-1].bis,1):isoOderNull(c.vertragsstart),bis:p.bis,k:p.kosten,iv:p.intervall};});
  r.push({von:plusTage(l[l.length-1].bis,1),bis:null,k:c.kosten,iv:c.kosten_intervall});
  var erster=r[0],ges=l.length>1?preisProzent(preisMonat(erster.k,erster.iv),preisMonat(c.kosten,c.kosten_intervall)):null;
  return '<div class="sect">'+t("Preisverlauf")+(ges==null?"":preisProzentHtml(ges))+'</div><section class="card"><div class="kvl">'+r.map(function(x,i){
    var wann=x.bis?(x.von&&x.von<=x.bis?fmtDate(x.von)+" – "+fmtDate(x.bis):tf("bis {0}",fmtDate(x.bis))):tf("ab {0}",fmtDate(x.von));
    var p=i?preisProzent(preisMonat(r[i-1].k,r[i-1].iv),preisMonat(x.k,x.iv)):null;
    return '<div class="kvr pvr"><span class="kk">'+esc(wann)+'</span><span class="kw">'+esc(eur(numOrNull(x.k)))+'<span class="pvz"><span class="pvp">'+esc(ivLabel(x.iv||"monatlich"))+'</span>'+preisProzentHtml(p)+'</span></span>'+
      (x.bis?'<button class="ibtn" type="button" data-a="pv-weg" data-id="'+esc(c.id)+'" data-bis="'+esc(x.bis)+'" aria-label="'+esc(tf("Preis bis {0} löschen",fmtDate(x.bis)))+'">'+ic("x",18)+'</button>':'<span class="pvl"></span>')+'</div>';
  }).reverse().join("")+'</div></section>';
}
async function preiseSpeichern(id,liste){
  var c=vertragById(id);if(!c)return false;
  var det=Object.assign({},c.details||{});
  if(liste.length)det.preise=liste;else delete det.preise;
  try{
    var r=await sb.from("contracts").update({details:Object.keys(det).length?det:null}).eq("id",id).select("id");
    geschrieben(r,t("Es wurde nichts geändert – fehlende Berechtigung?"));
    await ladeDaten();render();return true;
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);return false;}
}
async function preisWeg(id,bis){
  var c=vertragById(id);if(!c)return;
  var vorher=preisListe(c);
  if(await preiseSpeichern(id,vorher.filter(function(p){return p.bis!==bis;})))
    toastRueck(t("Preis gelöscht"),function(){return preiseSpeichern(id,vorher);});
}

/* ---- Meldungen ----
   Bis 1.26.0 setzte toast() die Klasse „show“, das Aussehen kennt aber nur „on“: Die Leiste war seit 1.0.0 unsichtbar.
   Mit Aktion (z. B. „Rückgängig“) und bei Fehlern bleibt sie 6 Sekunden stehen. Bei offenem Blatt erscheint sie oben. */
var toastTimer,TOAST_AKTION=null;
function toast(msg,err,aktion,ok){
  var el=$("#toast");if(!el)return;
  TOAST_AKTION=(aktion&&typeof aktion.fn==="function")?aktion:null;
  el.textContent="";
  if(ok&&!err){var hk=document.createElement("span");hk.className="tok";hk.innerHTML=ic("check",18);el.appendChild(hk);}
  var tx=document.createElement("span");tx.textContent=String(msg==null?"":msg);el.appendChild(tx);
  if(TOAST_AKTION){
    var k=document.createElement("button");
    k.type="button";k.setAttribute("data-a","toast-aktion");k.textContent=TOAST_AKTION.label||t("Rückgängig");
    el.appendChild(k);
  }
  if(err)fehlerAngezeigt("Meldung",msg);
  var oben=document.body.classList.contains("modal-open")||document.body.classList.contains("rf-open");
  el.className="on"+(err?" err":"")+(oben?" top":"");
  clearTimeout(toastTimer);toastTimer=setTimeout(toastWeg,(TOAST_AKTION||err)?6000:3600);
}
function toastWeg(){
  clearTimeout(toastTimer);TOAST_AKTION=null;
  var el=$("#toast");if(el)el.className="";
}
/* Umkehrbares fragt nicht vorher, sondern bietet 6 Sekunden „Rückgängig“ an */
function toastRueck(msg,fn,ok){toast(msg,false,{label:t("Rückgängig"),fn:fn},ok);}
/* Erfolgsmeldung mit Häkchen-Symbol (1.30.0) */
function toastOk(msg){toast(msg,false,null,true);}
/* ================= Katalog der Vertragsarten =================
   53 Arten in 7 Gruppen. Ein Haushalt hakt an, was er hat (butler.household_setup.arten);
   nur Angehaktes erscheint irgendwo in der Oberfläche.
     g             = Gruppe
     std           = Teil des Standardsatzes beim Einrichten
     spiegel       = kann aus AllTrack gespiegelt werden (optional, siehe spiegelArt());
                     ohne Verbindung eine ganz normale Art
     einzig        = sollte es nur einmal geben → Doppelt-Warnung
     felder        = artspezifische Zusatzfelder (Schlüssel aus FELDER)
     termin        = wiederkehrender Pflichttermin {k:Feldschlüssel, l:Beschriftung}
     kein_anbieter = Art ohne Anbieter (z. B. Ausweis) → Formular blendet das Feld aus
   Welche GRUNDFELDER (Kosten, Laufzeit …) eine Art zeigt, regelt ihr Profil (ART_PROFIL unten). */

var GRUPPEN=[
  {k:"wohnen",  label:"Wohnen & Energie",      icon:"house"},
  {k:"mobil",   label:"Mobilität",             icon:"auto"},
  {k:"vers",    label:"Versicherungen",        icon:"shield"},
  {k:"komm",    label:"Kommunikation & Medien",icon:"handy"},
  {k:"geld",    label:"Finanzen",              icon:"muenzen"},
  {k:"mitglied",label:"Mitgliedschaften",      icon:"ticket"},
  {k:"pflicht", label:"Pflichten & Ausweise",  icon:"stempel"}
];

/* Zusatzfelder: einmal definiert, von den Arten per Schlüssel referenziert */
var FELDER={
  objekt:         {l:"Objekt / Adresse",            t:"text"},
  flaeche:        {l:"Fläche (m²)",                 t:"num"},
  zimmer:         {l:"Zimmer",                      t:"num"},
  nebenkosten:    {l:"Nebenkosten (€/Monat)",       t:"eur"},
  zaehlernummer:  {l:"Zählernummer",                t:"text"},
  malo:           {l:"MaLo-ID",                     t:"text"},
  jahresverbrauch:{l:"Jahresverbrauch",             t:"num"},
  arbeitspreis:   {l:"Arbeitspreis (ct/Einheit)",   t:"num"},
  grundpreis:     {l:"Grundpreis (€/Monat)",        t:"eur"},
  marke:          {l:"Marke",                       t:"text"},
  modell:         {l:"Modell",                      t:"text"},
  kennzeichen:    {l:"Kennzeichen",                 t:"text"},
  fin:            {l:"Fahrgestellnummer (FIN)",     t:"text"},
  hsn:            {l:"HSN (zu 2.1)",                t:"text"},
  tsn:            {l:"TSN (zu 2.2)",                t:"text"},
  erstzulassung:  {l:"Erstzulassung",               t:"date"},
  hu_bis:         {l:"HU gültig bis",               t:"date"},
  deckungsart:    {l:"Deckungsumfang",              t:"text"},
  deckungssumme:  {l:"Deckungssumme (€)",           t:"eur"},
  selbstbeteiligung:{l:"Selbstbeteiligung (€)",     t:"eur"},
  sf_klasse:      {l:"Schadenfreiheitsklasse (SF)", t:"text"},
  sf_prozent:     {l:"SF-Beitragssatz (%)",         t:"num"},
  versichert:     {l:"Versichert ist",              t:"text"},
  tarif_stufe:    {l:"Tarif / Stufe",               t:"text"},
  rufnummer:      {l:"Rufnummer",                   t:"text"},
  datenvolumen:   {l:"Datenvolumen",                t:"text"},
  endgeraet:      {l:"Endgerät",                    t:"text"},
  geschwindigkeit:{l:"Geschwindigkeit",             t:"text"},
  router:         {l:"Router / Hardware",           t:"text"},
  profile:        {l:"Profile / Geräte",            t:"text"},
  iban:           {l:"IBAN",                        t:"text"},
  zinssatz:       {l:"Zinssatz (%)",                t:"num"},
  restschuld:     {l:"Restschuld (€)",              t:"eur"},
  laufzeit_bis:   {l:"Laufzeit bis",                t:"date"},
  depotnummer:    {l:"Depot-/Vertragsnummer",       t:"text"},
  leistungsumfang:{l:"Leistungsumfang",             t:"text"},
  mitgliedsnummer:{l:"Mitgliedsnummer",             t:"text"},
  wartung_bis:    {l:"Nächste Wartung",             t:"date"},
  kehr_bis:       {l:"Nächster Termin",             t:"date"},
  beitragsnummer: {l:"Beitragsnummer",              t:"text"},
  steuernummer:   {l:"Steuernummer / Aktenzeichen", t:"text"},
  dok_nummer:     {l:"Dokumentnummer",              t:"text"},
  ausgestellt_am: {l:"Ausgestellt am (Feld 4a)",    t:"date"},
  gueltig_bis:    {l:"Gültig bis",                  t:"date"},
  behoerde:       {l:"Ausstellende Behörde",        t:"text"},
  inhaber:        {l:"Inhaber",                     t:"text"}
};

var ARTEN={
  /* ---------- Wohnen & Energie ---------- */
  miete:          {g:"wohnen",label:"Miete",                      icon:"schluessel",std:1,einzig:1,felder:["objekt","flaeche","zimmer","nebenkosten"]},
  eigentum:       {g:"wohnen",label:"Wohneigentum / Finanzierung", icon:"haus_geld",felder:["objekt","flaeche","restschuld","zinssatz","laufzeit_bis"]},
  strom:          {g:"wohnen",label:"Strom",                      icon:"strom",std:1,spiegel:"strom",felder:["zaehlernummer","malo","jahresverbrauch","arbeitspreis","grundpreis"]},
  gas:            {g:"wohnen",label:"Gas",                        icon:"gas",spiegel:"gas",felder:["zaehlernummer","malo","jahresverbrauch","arbeitspreis","grundpreis"]},
  wasser:         {g:"wohnen",label:"Wasser & Abwasser",           icon:"wasser",std:1,spiegel:"wasser",felder:["zaehlernummer","jahresverbrauch"]},
  fernwaerme:     {g:"wohnen",label:"Fernwärme",                   icon:"heizkoerper",felder:["zaehlernummer","jahresverbrauch","arbeitspreis","grundpreis"]},
  heizoel:        {g:"wohnen",label:"Heizöl / Pellets",            icon:"fass",felder:["jahresverbrauch"]},
  hausverwaltung: {g:"wohnen",label:"Hausverwaltung / WEG",        icon:"gebaeude",felder:["objekt","leistungsumfang"]},
  heizungswartung:{g:"wohnen",label:"Heizungswartung",             icon:"tool",felder:["leistungsumfang","wartung_bis"],termin:{k:"wartung_bis",l:"Nächste Wartung"}},
  schornsteinfeger:{g:"wohnen",label:"Schornsteinfeger",           icon:"kamin",felder:["kehr_bis"],termin:{k:"kehr_bis",l:"Nächster Kehrtermin"}},
  muell:          {g:"wohnen",label:"Müllabfuhr",                  icon:"tonne",std:1,einzig:1,felder:["objekt","beitragsnummer"]},
  garage:         {g:"wohnen",label:"Garage / Stellplatz",         icon:"garage",felder:["objekt"]},

  /* ---------- Mobilität ---------- */
  fahrzeug:       {g:"mobil",label:"Fahrzeug",                    icon:"auto",std:1,kein_anbieter:1,felder:["kennzeichen","marke","modell","fin","hsn","tsn","erstzulassung","hu_bis"],termin:{k:"hu_bis",l:"HU / TÜV fällig"}},
  kfz_steuer:     {g:"mobil",label:"KFZ-Steuer",                  icon:"kennzeichen",felder:["kennzeichen","marke","modell","steuernummer"]},
  leasing:        {g:"mobil",label:"Leasing / Autofinanzierung",    icon:"auto_geld",felder:["kennzeichen","marke","modell","fin","laufzeit_bis","restschuld"]},
  oepnv:          {g:"mobil",label:"Deutschlandticket / ÖPNV",     icon:"bahn",felder:["tarif_stufe"]},
  fahrrad:        {g:"mobil",label:"Fahrrad / E-Bike",            icon:"fahrrad",kein_anbieter:1,felder:["marke","modell"]},

  /* ---------- Versicherungen ---------- */
  haftpflicht:    {g:"vers",label:"Privathaftpflicht",            icon:"schild_person",std:1,einzig:1,felder:["deckungssumme","selbstbeteiligung","versichert"]},
  hausrat:        {g:"vers",label:"Hausrat",                      icon:"sofa",std:1,einzig:1,felder:["objekt","deckungssumme","selbstbeteiligung"]},
  wohngebaeude:   {g:"vers",label:"Wohngebäude",                   icon:"haus_schild",einzig:1,felder:["objekt","deckungssumme","selbstbeteiligung"]},
  kfz_vers:       {g:"vers",label:"KFZ-Versicherung",             icon:"auto_schild",std:1,felder:["kennzeichen","marke","modell","fin","hsn","tsn","deckungsart","sf_klasse","sf_prozent","selbstbeteiligung"]},
  rechtsschutz:   {g:"vers",label:"Rechtsschutz",                  icon:"waage",einzig:1,felder:["deckungsart","selbstbeteiligung"]},
  kranken:        {g:"vers",label:"Krankenversicherung",          icon:"kreuz",std:1,felder:["tarif_stufe","inhaber"]},
  zahnzusatz:     {g:"vers",label:"Zahnzusatz",                   icon:"zahn",felder:["tarif_stufe","inhaber"]},
  bu:             {g:"vers",label:"Berufsunfähigkeit",             icon:"koffer_arbeit",std:1,felder:["deckungssumme","inhaber","laufzeit_bis"]},
  unfall:         {g:"vers",label:"Unfallversicherung",            icon:"pflaster",felder:["deckungssumme","inhaber"]},
  risikoleben:    {g:"vers",label:"Risikoleben",                   icon:"herz",felder:["deckungssumme","inhaber","laufzeit_bis"]},
  tierhalter:     {g:"vers",label:"Tierhalterhaftpflicht",         icon:"hund",felder:["versichert","deckungssumme"]},
  tierkranken:    {g:"vers",label:"Tierkrankenversicherung",        icon:"pfote",felder:["versichert","selbstbeteiligung"]},
  reise_vers:     {g:"vers",label:"Reiseversicherung",             icon:"flugzeug",felder:["deckungsart"]},
  elektronik:     {g:"vers",label:"Handy / Elektronik",            icon:"handy_schild",felder:["versichert","selbstbeteiligung"]},
  fahrrad_vers:   {g:"vers",label:"Fahrradversicherung",           icon:"rad_schild",felder:["versichert","deckungssumme"]},
  vers_sonst:     {g:"vers",label:"Weitere Versicherung",          icon:"schild_mehr",felder:["versichert","deckungsart","deckungssumme"]},

  /* ---------- Kommunikation & Medien ---------- */
  internet:       {g:"komm",label:"Internet / Festnetz",          icon:"wlan",std:1,einzig:1,felder:["geschwindigkeit","router","rufnummer"]},
  mobilfunk:      {g:"komm",label:"Mobilfunk",                    icon:"handy",std:1,felder:["rufnummer","datenvolumen","endgeraet"]},
  streaming_video:{g:"komm",label:"Streaming Video",              icon:"play",felder:["tarif_stufe","profile"]},
  streaming_musik:{g:"komm",label:"Streaming Musik",              icon:"note",felder:["tarif_stufe","profile"]},
  presse:         {g:"komm",label:"Zeitung / Zeitschrift",         icon:"zeitung",felder:["tarif_stufe"]},
  cloud:          {g:"komm",label:"Cloud / Software-Abo",          icon:"wolke",felder:["tarif_stufe","profile"]},

  /* ---------- Finanzen ---------- */
  girokonto:      {g:"geld",label:"Girokonto",                    icon:"geldboerse",std:1,felder:["iban"]},
  kreditkarte:    {g:"geld",label:"Kreditkarte",                  icon:"karte",felder:["tarif_stufe","zinssatz"]},
  depot:          {g:"geld",label:"Depot / Sparplan",              icon:"kurve",felder:["depotnummer"]},
  bauspar:        {g:"geld",label:"Bausparvertrag",                icon:"sparschwein",felder:["depotnummer","zinssatz","laufzeit_bis"]},
  rente:          {g:"geld",label:"Private Rente / Riester",       icon:"senior",felder:["depotnummer","inhaber","laufzeit_bis"]},
  kredit:         {g:"geld",label:"Ratenkredit",                   icon:"geldschein",felder:["depotnummer","zinssatz","restschuld","laufzeit_bis"]},

  /* ---------- Mitgliedschaften ---------- */
  fitness:        {g:"mitglied",label:"Fitnessstudio",            icon:"hantel",felder:["mitgliedsnummer","leistungsumfang"]},
  verein:         {g:"mitglied",label:"Verein",                   icon:"ball",felder:["mitgliedsnummer","leistungsumfang"]},
  autoclub:       {g:"mitglied",label:"Automobilclub",            icon:"strasse",felder:["mitgliedsnummer","leistungsumfang"]},

  /* ---------- Pflichten & Ausweise ---------- */
  rundfunk:       {g:"pflicht",label:"Rundfunkbeitrag",           icon:"fernseher",std:1,einzig:1,felder:["beitragsnummer","objekt"]},
  grundsteuer:    {g:"pflicht",label:"Grundsteuer",               icon:"amt",felder:["objekt","steuernummer","gueltig_bis"],termin:{k:"gueltig_bis",l:"Nächste Fälligkeit"}},
  personalausweis:{g:"pflicht",label:"Personalausweis",            icon:"ausweis",kein_anbieter:1,einzig:0,felder:["inhaber","dok_nummer","gueltig_bis","behoerde"],termin:{k:"gueltig_bis",l:"Läuft ab"}},
  reisepass:      {g:"pflicht",label:"Reisepass",                 icon:"pass",kein_anbieter:1,felder:["inhaber","dok_nummer","gueltig_bis","behoerde"],termin:{k:"gueltig_bis",l:"Läuft ab"}},
  fuehrerschein:  {g:"pflicht",label:"Führerschein",               icon:"fuehrerschein",kein_anbieter:1,felder:["inhaber","dok_nummer","ausgestellt_am","gueltig_bis","behoerde"],termin:{k:"gueltig_bis",l:"Umtausch fällig"}},

  sonstiges:      {g:"pflicht",label:"Sonstiges",                 icon:"doc",felder:[]}
};

/* ---------- Profile: welche Grundfelder eine Art braucht ----------
   Alles, was ein Profil nicht nennt, blendet das Formular aus und die App
   rechnet damit nicht (z. B. keine Kündigungsfristen für Ausweis oder Rundfunk).
   kl = Bezeichnung des Kostenfelds */
var PROFILE={
  vertrag:     {felder:["produkt","kundennummer","vertragsnummer","kosten","beginn","ml","kf","vl"]},
  miete:       {felder:["vertragsnummer","kosten","beginn","ml","kf"],kl:"Miete (€)",typ:{ml:0,kf:3}},
  versorger:   {felder:["kundennummer","vertragsnummer","kosten"],kl:"Abschlag / Gebühr (€)"},
  abgabe:      {felder:["kosten"],kl:"Betrag (€)"},
  konto:       {felder:["produkt","kundennummer","kosten","beginn"],kl:"Gebühr (€)"},
  finanzierung:{felder:["produkt","vertragsnummer","kosten","beginn"],kl:"Rate (€)"},
  sparen:      {felder:["produkt","vertragsnummer","kosten","beginn","kf"],kl:"Sparrate (€)"},
  dienst:      {felder:["kundennummer","kosten"]},
  dokument:    {felder:[]},
  sache:       {felder:[]}
};
/* Profil, Anbieter-Bezeichnung (al), Pflicht-Zusatzfelder (pf), Kostenbezeichnung (kl),
   übliche Fristen (typ) je Art – ohne Eintrag gilt „vertrag“ mit „Anbieter“ */
var ART_PROFIL={
  miete:{p:"miete",al:"Vermieter"}, garage:{p:"miete",al:"Vermieter"},
  eigentum:{p:"finanzierung",al:"Bank / Kreditgeber"},
  strom:{kl:"Abschlag (€)",typ:{ml:12,kf:1,vl:1}}, gas:{kl:"Abschlag (€)",typ:{ml:12,kf:1,vl:1}},
  fernwaerme:{kl:"Abschlag (€)"}, wasser:{p:"versorger",al:"Versorger"},
  heizoel:{p:"dienst",al:"Händler"}, hausverwaltung:{al:"Verwaltung"},
  schornsteinfeger:{p:"dienst",al:"Schornsteinfeger"}, muell:{p:"versorger",al:"Entsorger / Gemeinde"},
  fahrzeug:{p:"sache",pf:["kennzeichen"]}, fahrrad:{p:"sache",pf:["marke"]},
  kfz_steuer:{p:"abgabe",al:"Zollamt",kl:"Steuer (€)",iv:"jaehrlich"}, leasing:{p:"finanzierung",al:"Leasinggeber"},
  girokonto:{p:"konto",al:"Bank",kl:"Kontoführung (€)"}, kreditkarte:{p:"konto",al:"Bank",kl:"Jahresgebühr (€)",iv:"jaehrlich"},
  depot:{p:"konto",al:"Bank / Broker",kl:"Sparrate (€)"}, bauspar:{p:"sparen",al:"Bausparkasse"},
  rente:{p:"sparen",al:"Anbieter"}, kredit:{p:"finanzierung",al:"Bank"},
  fitness:{al:"Studio",kl:"Beitrag (€)",typ:{ml:12,kf:1,vl:1}}, verein:{al:"Verein",kl:"Beitrag (€)"}, autoclub:{al:"Club",kl:"Beitrag (€)",typ:{ml:12,kf:3,vl:12}},
  internet:{typ:{ml:24,kf:1,vl:1}}, mobilfunk:{typ:{ml:24,kf:1,vl:1}},
  rundfunk:{p:"abgabe",al:"Beitragsservice",kl:"Beitrag (€)",iv:"vierteljaehrlich"}, grundsteuer:{p:"abgabe",al:"Gemeinde / Stadt",kl:"Steuer (€)",iv:"vierteljaehrlich"},
  personalausweis:{p:"dokument",pf:["inhaber","gueltig_bis"]}, reisepass:{p:"dokument",pf:["inhaber","gueltig_bis"]},
  fuehrerschein:{p:"dokument",pf:["inhaber"]}
};
/* Versicherungen: Versicherer, Beitrag, Versicherungsnummer, meist 1 Jahr mit 3 Monaten Frist (§ 11 VVG: 1 bis 3), Kfz 1 Monat */
Object.keys(ARTEN).forEach(function(k){
  if(ARTEN[k].g==="vers"&&!ART_PROFIL[k])ART_PROFIL[k]={al:k==="kranken"?"Krankenkasse / Versicherer":"Versicherer",kl:"Beitrag (€)",
    vn:"Versicherungsnummer",iv:k==="kranken"?null:"jaehrlich",typ:k==="kranken"?null:{ml:12,kf:/^(kfz_vers|bu|risikoleben)$/.test(k)?1:3,vl:12}};
});
function artProfil(k){
  var ap=ART_PROFIL[k]||{},pr=PROFILE[ap.p||"vertrag"];
  return {felder:pr.felder,kl:ap.kl||pr.kl||"Kosten (€)",al:ap.al||"Anbieter",vn:ap.vn||"Vertragsnummer",
          pf:ap.pf||[],typ:ap.typ||pr.typ||null,iv:ap.iv||"monatlich"};
}
function grundfeld(k,f){return artProfil(k).felder.indexOf(f)>=0;}
/* Rechnet All-Home für diese Art Kündigungsfristen? */
function hatFristen(k){return grundfeld(k||"sonstiges","ml");}

/* ---------- Helfer rund um den Katalog ---------- */
function artInfo(k){
  var a=ARTEN[k];
  if(!a)return {key:"sonstiges",icon:"doc",label:t("Sonstiges"),g:"pflicht",felder:[]};
  return {key:k,icon:a.icon,label:t(a.label),g:a.g,spiegel:a.spiegel,einzig:a.einzig,
          felder:a.felder||[],termin:a.termin,kein_anbieter:a.kein_anbieter};
}
function artenDerGruppe(g){return Object.keys(ARTEN).filter(function(k){return ARTEN[k].g===g&&k!=="sonstiges";});}
function standardArten(){return Object.keys(ARTEN).filter(function(k){return !!ARTEN[k].std;});}
function artFelder(k){
  return artInfo(k).felder.map(function(f){
    var d=FELDER[f]||{l:f,t:"text"};
    return {k:f,l:t(d.l),t:d.t};
  });
}
/* Arten, die dieser Haushalt angehakt hat (leer = noch nicht eingerichtet) */
function aktiveArten(){return (SETUP&&Array.isArray(SETUP.arten))?SETUP.arten:[];}
function artAktiv(k){return aktiveArten().indexOf(k)>=0;}

/* ================= Anbieter-Logos =================
   Markenzeichen aus Simple Icons (simpleicons.org, CC0), direkt eingebettet:
   kein Abruf fremder Server, nichts verrät, bei wem der Haushalt Kunde ist.
   [Kennung, Erkennungsmuster für den Anbieternamen, Markenfarbe, Name, SVG-Pfad 24×24]
   Reihenfolge zählt: Speziellere Muster (Apple TV) stehen vor allgemeineren (Apple). */
var LOGOS=[
  ["deutschetelekom",/telekom|magenta/i,"E20074","Telekom","M6.72 15.84h-4.8v-4.8h4.79v4.8zM1.92 0v8.16H3.36v-.24c0-3.84 2.16-6.24 6.24-6.24h.24v17.28c0 2.40-.96 3.36-3.36 3.36h-.72V24h12.48v-1.68h-.72c-2.40 0-3.36-.96-3.36-3.36V1.68h.24c4.08 0 6.24 2.40 6.24 6.24v.24h1.44V0Zm15.36 15.84h4.8v-4.8h-4.79v4.8z"],
  ["vodafone",/vodafone|kabel ?deutschland|unitymedia/i,"E60000","Vodafone","M12 0A12 12 0 0 0 0 12A12 12 0 0 0 12 24A12 12 0 0 0 24 12A12 12 0 0 0 12 0M16.25 1.12C16.57 1.12 16.9 1.15 17.11 1.22C14.94 1.67 13.21 3.69 13.22 6C13.22 6.05 13.22 6.11 13.23 6.17C16.87 7.06 18.5 9.25 18.5 12.28C18.54 15.31 16.14 18.64 12.09 18.65C8.82 18.66 5.41 15.86 5.39 11.37C5.38 8.4 7 5.54 9.04 3.85C11.04 2.19 13.77 1.13 16.25 1.12Z"],
  ["o2",/\bo2\b|o₂|telef[oó]nica/i,"0050FF","O2","M9.47.19C3.83.19 0 4.27 0 9.92c0 5.32 3.86 9.73 9.47 9.73 5.61 0 9.43-4.41 9.43-9.73C18.91 4.27 15.12.19 9.47.19zm-.00 2.77c3.68 0 5.79 3.42 5.79 6.96 0 3.31-1.78 6.96-5.79 6.96-4.01 0-5.83-3.64-5.83-6.96 0-3.53 2.15-6.96 5.83-6.96zm11.69 12.48a5.47 5.47 0 0 0-2.44.59l.13 1.37c.54-.35 1.20-.66 1.9-.66.69 0 1.34.35 1.34 1.11 0 1.51-2.79 3.84-3.56 4.58v1.38H24v-1.30h-3.36c1.34-1.32 3.1-2.92 3.1-4.67 0-1.61-1.01-2.40-2.58-2.40z"],
  ["1and1",/\b1 ?(&|und|and) ?1\b/i,"003D8F","1&1","M0 0v24h24V0zm11.72 5.79c1.56 0 2.67 1.04 2.67 2.47 0 1.04-.43 1.82-1.75 2.92l1.95 2.65c.16-.15.30-1.05.27-1.78-.00-.09-.02-.34-.04-.62h1.81c0 .24.02.59.02.68 0 1.43-.22 2.33-.91 3.20L17.2 17.22h-2.23l-.50-.68c-.82.66-1.55.91-2.71.90-2.28-.01-3.86-1.17-4.00-3.24-.09-1.24.74-2.51 2.32-3.42C9.05 9.48 8.84 9.03 8.84 8.21c0-1.39 1.19-2.42 2.88-2.42zm-9.42.13h4.06v11.30H4.1V7.74H2.29zm14.45 0h4.07v11.30H18.55V7.74h-1.81zm-5.04 1.49c-.55 0-.93.36-.93.84 0 .47.14.73.79 1.56.77-.56 1.06-1.07 1.06-1.58 0-.50-.35-.83-.92-.83zm-.52 4.81c-1.00.66-1.40 1.31-1.39 1.92.03.93.81 1.52 1.95 1.52.70 0 1.17-.26 1.58-.59z"],
  ["freenet",/freenet/i,"84BC34","freenet","M9.33 6.18c-.77-.17-1.58-.48-4.27-1.88C1.48 2.47.69 2.33.23 3.08c-.62.99-.05 3.51 2.42 8.10 1.59 3.02 4.11 6.90 4.57 7.42.10.10.22.14.33.07.10-.07.15-.15.07-.31-.38-.70-1.68-3.41-2.28-4.81-1.41-3.39-1.73-4.54-1.25-4.80.14-.07.31-.02.70.21 1.35.72 4.33 3.02 4.87 4.63.22.70.34 1.51.39 4.39.07 3.79.34 4.49 1.27 4.49 1.23 0 3.29-1.71 6.36-6.00 2.02-2.81 4.38-6.77 4.63-7.4.07-.14 0-.24-.09-.31-.10-.07-.22-.05-.31.09-.46.65-2.33 3.07-3.36 4.25-2.45 2.81-3.34 3.63-3.84 3.38-.14-.07-.17-.24-.17-.65 0-1.47.63-5.02 1.87-6.22.53-.53 1.25-1.03 3.91-2.5 3.51-1.95 4.01-2.52 3.55-3.29-.62-.99-3.22-1.80-8.77-2.12-3.62-.22-8.50-.14-9.2-.02-.15.02-.22.10-.24.22 0 .10.07.21.24.21.84.05 4.03.34 5.64.56 3.85.55 5.09.87 5.09 1.41 0 .14-.14.26-.53.46-1.39.79-5.02 2.04-6.75 1.66"],
  ["sparkasse",/sparkasse/i,"FF0000","Sparkasse","M7.06 12.31v1.85h14.18v6.78c.03 1.66-1.41 3.11-3.07 3.07H5.84c-1.66.03-3.10-1.41-3.07-3.07v-1.23H16.91v-1.85H2.76v-6.78c-.03-1.66 1.41-3.10 3.07-3.07h12.33c1.66-.04 3.1 1.41 3.07 3.07v1.23H7.06zm4.92-6.15c1.70 0 3.08-1.38 3.08-3.08S13.68 0 11.98 0 8.91 1.38 8.91 3.08s1.38 3.08 3.08 3.08z"],
  ["n26",/\bn26\b/i,"48AC98","N26","M0 3.80v1.20h7.44V3.80H0zM12.69 7.29c-2.03 0-3.04 1.25-3.04 2.68 0 .23.03.47.09.73l1.39.14a3.70 3.70 0 0 1-.09-.79c0-1.07.71-1.59 1.60-1.59.87 0 1.51.48 1.51 1.65 0 1.19-.58 2.00-1.46 2.88-.93.92-2.4 2.03-3.11 2.53v1.09h6.13v-1.20h-4.17c.69-.48 1.69-1.28 2.13-1.72.50-.50 1.93-1.79 1.93-3.64 0-1.90-1.24-2.77-2.92-2.77zm8.34 0c-1.98 0-3.45 1.52-3.45 4.92 0 3.02 1.23 4.51 3.36 4.51 1.75 0 3.07-1.20 3.07-3.17 0-1.54-.82-3.07-2.79-3.07-1.1 0-1.88.51-2.28 1.26 0-1.78.62-3.33 2.09-3.33.94 0 1.31.54 1.51 1.42l1.37-.27c-.32-1.53-1.29-2.27-2.86-2.27zM.07 7.39v9.23h1.33v-6.31c0-.56-.01-.90-.04-1.22h.03c.14.37.30.70.54 1.12l3.73 6.41h1.69V7.39H6.04v6.31c0 .56.01.90.04 1.22h-.03a7.25 7.25 0 0 0-.54-1.12L1.78 7.39H.08zm20.82 4.18c1.11 0 1.74.82 1.74 1.99 0 1.26-.72 2.03-1.70 2.03-1.09 0-1.84-1.00-1.97-2.33.33-1.13 1.06-1.70 1.93-1.70zM0 19.01v1.19h7.44v-1.19H0z"],
  ["commerzbank",/commerzbank/i,"FFCC33","Commerzbank","M6.28 1.54a.02.02 0 0 0-.01.01l-4.74 8.21-1.40 2.42c.45.77.79 1.35 1.22 2.09.67 1.16 1.55 1.60 3.13 1.89a12.9 12.9 0 0 1 .70-1.39l2.78-4.82 2.79-4.83c.40-.70 1.30-2.14 2.57-2.96-.04.03-.07.06-.11.09.07-.05.14-.09.21-.14.46-.28.98-.47 1.41-.52.34-.04 1.47-.04 2.74-.04zm11.59.51c-1.05-.01-1.46.01-2.54.01-1.39 0-2.38.89-3.08 1.77.37.49.68.97.86 1.29a13357.60 13357.60 0 0 0 5.57 9.65c.40.7 1.21 2.20 1.28 3.71.03.57-.08 1.17-.27 1.59-.13.3-.65 1.21-1.26 2.25L24 12.68v-.01a.01.01 0 0 0-.00-.01zM.00 8.16l.10 4.95L0 8.16zm.09 4.95 1.13 1.96 4.26 7.38a.01.01 0 0 0 .01.01h12.27c.45-.78.66-1.15 1.31-2.28.71-1.24.28-2.68-.04-3.47-.62.08-1.18.09-1.55.09H6.35c-.81 0-2.50-.05-3.85-.74-.51-.26-.97-.65-1.25-1.03-.18-.24-.63-1.00-1.16-1.92z"],
  ["deutschebank",/deutsche ?bank/i,"0018A8","Deutsche Bank","M3.38 3.38v17.25h17.25V3.38H3.38zM0 0h24v24H0V0zm5.25 18.23 9.15-12.45h4.35L9.6 18.23H5.25z"],
  ["paypal",/paypal/i,"002991","PayPal","M15.61 4.65H8.94L6.64 19.25H1.82L4.86 0h8.00c3.75 0 6.38 2.29 6.47 5.51-.65-.48-2.10-.86-3.72-.86m6.57 5.55c0 3.41-3.01 6.85-6.96 6.85h-2.49L11.60 24H6.74l1.84-11.54h3.59c4.21 0 7.35-3.63 7.15-6.95a5.24 5.24 0 0 1 2.85 4.69M9.65 5.55h6.41c.91 0 1.94.22 2.36.54-.20 2.74-2.65 5.48-6.44 5.48H8.71Z"],
  ["revolut",/revolut/i,"191C1F","Revolut","M20.91 6.96C20.91 3.12 17.79 0 13.95 0H2.42v3.86h10.98c1.74 0 3.18 1.37 3.21 3.04.02.84-.30 1.63-.89 2.23-.59.60-1.38.93-2.21.93H9.23a.28.28 0 0 0-.28.28v3.43c0 .06.02.11.05.16L16.26 24h5.31l-7.27-10.09c3.66-.18 6.61-3.26 6.61-6.95zM6.89 5.92H2.42V24h4.47z"],
  ["klarna",/klarna/i,"FFB3C7","Klarna","M4.59 2v20H0V2h4.59zm11.46 0c0 4.19-1.58 8.11-4.42 11.07l-.28.28L17.70 22h-5.67l-6.89-9.4 1.78-1.33c2.86-2.14 4.54-5.38 4.64-8.92L11.56 2h4.49zM21.5 17a2.5 2.5 0 110 5 2.5 2.5 0 010-5z"],
  ["bunq",/\bbunq\b/i,"3394D7","bunq","M16.41 14.62h1.10v-2.90a2.48 2.48 0 0 0-2.48-2.48 2.48 2.48 0 0 0-2.48 2.48v2.90h1.10v-2.90c0-.84.62-1.52 1.38-1.52.76 0 1.38.68 1.38 1.52zm-6.07-5.24h1.10v2.90a2.48 2.48 0 0 1-2.48 2.48 2.48 2.48 0 0 1-2.48-2.48V9.38h1.10v2.90c0 .84.62 1.52 1.38 1.52.76 0 1.38-.68 1.38-1.52zM0 7.03V12c0 .05.00.09.00.14H0v2.48h.96l.06-.48A2.76 2.76 0 0 0 5.52 12a2.76 2.76 0 0 0-4.41-2.21V7.04zm2.69 3.17c.95 0 1.72.80 1.72 1.79 0 .99-.77 1.79-1.73 1.79-.95 0-1.72-.80-1.72-1.79 0-.99.77-1.79 1.72-1.79zm18.55-.96A2.76 2.76 0 0 0 18.48 12a2.76 2.76 0 0 0 4.41 2.21v2.76H24V12a2.15 2.15 0 0 0-.00-.14H24V9.38h-.96l-.06.48a2.74 2.74 0 0 0-1.74-.62zm.07.96c.95 0 1.72.80 1.72 1.79 0 .99-.77 1.79-1.72 1.79-.95 0-1.73-.80-1.73-1.79 0-.99.77-1.79 1.73-1.79Z"],
  ["visa",/\bvisa\b/i,"1A1F71","Visa","M9.11 8.26L5.97 15.76H3.92L2.37 9.78c-.09-.37-.17-.50-.46-.66C1.45 8.86.68 8.63 0 8.48l.05-.22h3.3a.90.90 0 1.89.76l.82 4.34 2.02-5.10zm8.03 5.05c.01-1.98-2.74-2.09-2.72-2.97.01-.27.26-.56.82-.63a3.66 3.66 0 11.91.34l.34-1.59a5.21 5.21 0 00-1.81-.33c-1.92 0-3.27 1.02-3.28 2.48-.01 1.08.96 1.68 1.70 2.04.76.37 1.01.60 1.01.93-.01.50-.60.72-1.16.73-.97.01-1.54-.26-1.99-.47l-.35 1.64c.45.21 1.29.39 2.16.40 2.04 0 3.37-1.01 3.38-2.56m5.06 2.45H24l-1.56-7.50h-1.66a.88.88 0 00-.83.55l-2.91 6.95h2.04l.41-1.12h2.49zm-2.16-2.66l1.02-2.81.59 2.81zm-8.16-4.84l-1.60 7.50H8.34l1.60-7.50z"],
  ["mastercard",/mastercard/i,"EB001B","Mastercard","M11.34 18.03c.06.05.12.10.18.15-1.18.78-2.59 1.24-4.11 1.24C3.32 19.42 0 16.10 0 12c0-4.09 3.32-7.42 7.42-7.42 1.52 0 2.93.46 4.11 1.24-.06.05-.12.10-.17.15C9.6 7.49 8.60 9.69 8.60 12c0 2.31 1.00 4.51 2.75 6.03zm5.24-13.45c-1.52 0-2.93.46-4.11 1.24.06.05.12.10.17.15C14.4 7.49 15.40 9.69 15.40 12c0 2.31-1.00 4.51-2.75 6.03-.06.05-.12.10-.18.15 1.18.78 2.59 1.24 4.11 1.24C20.68 19.42 24 16.10 24 12c0-4.09-3.32-7.42-7.42-7.42zM12 6.17c-.10.07-.19.15-.28.23C10.16 7.76 9.17 9.77 9.17 12c0 2.24.99 4.24 2.55 5.59.09.08.18.16.28.23.10-.07.19-.15.28-.23 1.56-1.36 2.55-3.36 2.55-5.59 0-2.23-.99-4.24-2.55-5.59-.09-.08-.18-.16-.28-.23z"],
  ["netflix",/netflix/i,"E50914","Netflix","m5.40 0 8.35 23.60c2.35.06 4.86.40 4.86.40L10.11 0H5.40zm8.49 0v9.17l4.71 13.33V0h-4.71zM5.40 1.5V24c1.87-.23 2.81-.31 4.71-.40V14.83L5.40 1.5z"],
  ["spotify",/spotify/i,"1ED760","Spotify","M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.52 17.34c-.24.36-.66.48-1.02.24-2.82-1.74-6.36-2.10-10.56-1.14-.42.12-.78-.18-.90-.54-.12-.42.18-.78.54-.9 4.56-1.02 8.52-.6 11.64 1.32.42.18.48.66.30 1.02zm1.44-3.3c-.30.42-.84.6-1.26.3-3.24-1.98-8.16-2.58-11.94-1.38-.48.12-1.02-.12-1.14-.6-.12-.48.12-1.02.6-1.14C9.6 9.9 15 10.56 18.72 12.84c.36.18.54.78.24 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.30c-.6.18-1.2-.18-1.38-.72-.18-.60.18-1.2.72-1.38 4.26-1.26 11.28-1.02 15.72 1.62.54.3.72 1.02.42 1.56-.30.42-1.02.60-1.56.3z"],
  ["appletv",/apple ?tv/i,"000000","Apple TV","M20.57 17.73h-1.81l-3.34-9.20h1.63l2.02 5.99c.07.23.27.9.59 2.01l.30-.997.33-1.01 2.09-6.00H24zm-5.34-.07a5.76 5.76 0 0 1-1.55.21c-1.23 0-1.84-.69-1.84-2.09V9.65h-1.06V8.53h1.12V7.08l1.48-.60v2.06h1.71v1.11H13.38v5.80c0 .45.07.75.21.93.14.18.40.26.75.26.21 0 .49-.04.88-.12zm-7.29-5.34c.02 1.76 1.55 2.36 1.57 2.37-.02.04-.25.84-.81 1.66-.49.71-.99 1.42-1.79 1.44-.78.02-1.03-.46-1.93-.46-.89 0-1.17.45-1.91.48-.76.03-1.34-.78-1.84-1.48-.998-1.45-1.76-4.10-.73-5.88.51-.89 1.43-1.45 2.42-1.46.75-.02 1.47.51 1.93.51.46 0 1.33-.63 2.23-.54.38.02 1.45.16 2.14 1.15-.06.03-1.28.74-1.27 2.22M6.47 7.99c.40-.49.69-1.18.61-1.86-.58.03-1.29.39-1.72.88-.38.44-.71 1.14-.62 1.81.65.05 1.33-.34 1.73-.82Z"],
  ["applemusic",/apple ?music/i,"FA243C","Apple Music","M23.99 6.12a9.23 9.23 0 00-.24-2.19c-.32-1.31-1.06-2.31-2.18-3.04a5.02 5.02 0 00-1.88-.73 10.50 10.50 0 00-1.56-.15c-.04-.00-.08-.01-.12-.01H5.99c-.15.01-.30.02-.46.03-.75.04-1.49.12-2.19.4-1.34.53-2.3 1.45-2.87 2.78-.19.45-.29.93-.36 1.41-.06.39-.09.79-.1 1.18 0 .03-.01.06-.01.09v12.22c.01.14.02.28.03.42.05.81.15 1.62.50 2.37.65 1.42 1.74 2.35 3.23 2.80.42.13.86.19 1.29.23.56.05 1.11.06 1.67.06h11.03a12.5 12.5 0 001.57-.1c.82-.11 1.60-.35 2.29-.81a5.05 5.05 0 001.88-2.21c.19-.42.29-.87.37-1.32.11-.68.14-1.36.14-2.04-.00-3.8 0-7.59-.00-11.39zm-6.42 3.99v5.71c0 .42-.06.83-.24 1.21-.29.59-.76.96-1.39 1.14-.35.1-.71.16-1.07.17-.95.04-1.77-.6-1.94-1.54a1.88 1.88 0 11.04-2.02c.32-.16.67-.25 1.02-.32.38-.08.76-.15 1.13-.24.27-.06.46-.23.51-.52a.90.90 0 00.02-.19c0-1.81 0-3.63-.00-5.44a.72.72 0 00-.03-.18c-.04-.15-.15-.24-.30-.23-.16.01-.32.04-.47.07-.76.15-1.52.30-2.28.46l-2.33.47-1.37.28c-.02.00-.03.01-.05.01-.28.08-.38.20-.39.49-.00.04 0 .09 0 .13-.00 2.60 0 5.20-.00 7.80 0 .42-.05.84-.21 1.23-.28.64-.77 1.04-1.43 1.23-.35.1-.71.16-1.07.17-.96.04-1.75-.6-1.92-1.54-.14-.81.23-1.69 1.15-2.08.36-.15.73-.23 1.11-.31.29-.06.57-.12.86-.18.38-.08.58-.32.6-.71v-.15c0-2.96 0-5.92.00-8.88 0-.12.01-.25.04-.37.07-.28.27-.45.55-.52.26-.07.52-.11.77-.17.73-.15 1.47-.30 2.2-.44l2.27-.46c.67-.13 1.34-.27 2.01-.40.22-.04.44-.09.66-.11.31-.03.52.17.55.48.01.07.01.15.01.22.00 1.91.00 3.82 0 5.73z"],
  ["icloud",/icloud/i,"3693F3","iCloud","M13.76 4.29a6.51 6.51 0 0 0-5.67 3.33 3.57 3.57 0 0 0-1.56-.36 3.57 3.57 0 0 0-3.52 3A4.92 4.92 0 0 0 0 14.80a4.92 4.92 0 0 0 4.92 4.91 4.93 4.93 0 0 0 .62-.04h14.42c2.31-.27 4.04-2.26 4.04-4.59v-.01a4.59 4.59 0 0 0-3.73-4.51 6.51 6.51 0 0 0-6.51-6.27z"],
  ["apple",/\bapple\b/i,"000000","Apple","M12.15 6.90c-.95 0-2.42-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.67-.55 9.10 1.52 12.09 1.01 1.45 2.21 3.09 3.79 3.04 1.52-.07 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.16-1.69 1.64-3.33 1.66-3.42-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.60-4.56-1.43-2.09-3.62-2.32-4.39-2.38-2-.16-3.67 1.09-4.61 1.09zM15.53 3.83c.84-1.01 1.4-2.43 1.25-3.83-1.21.05-2.66.81-3.53 1.82-.78.90-1.45 2.34-1.27 3.71 1.34.10 2.71-.69 3.56-1.70"],
  ["youtube",/youtube/i,"FF0000","YouTube","M23.50 6.19a3.02 3.02 0 0 0-2.12-2.14C19.50 3.54 12 3.54 12 3.54s-7.50 0-9.38.51A3.02 3.02 0 0 0 .50 6.19C0 8.07 0 12 0 12s0 3.93.50 5.81a3.02 3.02 0 0 0 2.12 2.14c1.87.51 9.38.51 9.38.51s7.50 0 9.38-.51a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.50-5.81zM9.54 15.57V8.43L15.82 12l-6.27 3.57z"],
  ["dazn",/\bdazn\b/i,"F8F8F5","DAZN","M14.77 8.29l.77-2.60.79 2.60zm3.85 2.27l-2.02-6.13c-.04-.14-.10-.22-.15-.27-.06-.04-.15-.06-.28-.06h-1.12a.48.48 0 0 0-.28.07c-.06.04-.11.13-.15.26l-2.04 6.13c-.03.03-.04.10-.04.19 0 .15.09.22.27.22h.84c.08 0 .14-.00.19-.01a.21.21 0 0 0 .12-.05.33.33 0 0 0 .08-.12c.02-.05.05-.12.07-.20l.32-1.07h2.31l.33 1.05c.03.09.05.16.08.21a.40.40 0 0 0 .09.12c.03.03.07.05.11.05h.00c.04.01.10.01.17.01h.90c.18 0 .27-.07.27-.22a.59.59 0 0 0-.01-.09.88.88 0 0 0-.04-.11l.00.01zm-.99 2.47h-.65c-.17 0-.28.02-.33.07-.06.05-.08.15-.08.29v3.64l-1.91-3.65c-.08-.15-.15-.25-.23-.29-.07-.04-.20-.06-.39-.06h-.60c-.17 0-.28.03-.33.07-.06.05-.08.15-.08.29v6.14c0 .15.03.25.08.29.05.05.16.07.33.07h.66c.17 0 .28-.02.33-.07.06-.05.08-.15.08-.29v-3.65l1.91 3.66c.08.15.15.25.23.29.07.04.20.06.39.06h.60c.17 0 .28-.02.33-.07.05-.05.08-.15.08-.29v-6.14c0-.15-.03-.25-.08-.29-.06-.05-.17-.07-.33-.07zm3.20-.58l1.67 1.67v8.38H1.50V14.11l1.66-1.66a.63.63 0 0 0 0-.89L1.50 9.89V1.50h20.99v8.38l-1.67 1.67a.63.63 0 0 0 0 .89zM24 0H0v10.61L1.39 12 0 13.39V24h24V13.39L22.61 12 24 10.61zM10.67 18.47H7.96l2.85-4.01a.67.67 0 0 0 .09-.15.42.42 0 0 0 .02-.14v-.77c0-.15-.03-.25-.08-.29-.06-.05-.17-.07-.33-.07H6.38c-.15 0-.24.03-.29.08-.04.06-.07.17-.07.34v.58c0 .17.02.29.07.34.04.06.14.08.29.08h2.54L6.11 18.47a.44.44 0 0 0-.11.27v.79c0 .15.03.24.08.29.06.05.17.07.33.07h4.25c.15 0 .24-.03.29-.08.04-.06.07-.17.07-.34v-.58c0-.17-.02-.29-.07-.34-.04-.06-.14-.08-.29-.08zM9.41 8.23c0 .26-.02.48-.05.66-.04.18-.09.32-.17.43a.65.65 0 0 1-.32.23 1.52 1.52 0 0 1-.49.07h-.79v-4.17h.79c.37 0 .63.11.79.32.16.21.24.57.24 1.07v1.39zm1.38-2.79c-.23-.46-.53-.80-.92-1.01-.39-.22-.88-.33-1.47-.33H6.42c-.17 0-.28.02-.33.07-.05.05-.08.15-.08.29v6.14c0 .15.03.25.08.29.06.05.17.07.33.07h2.22c1.05 0 1.76-.45 2.15-1.34.09-.20.15-.41.19-.62a4.91 4.91 0 0 0 .05-.80V6.91c0-.37-.02-.66-.05-.87a2.2 2.2 0 0 0-.19-.61l.01.01z"],
  ["sky",/\bsky\b/i,"0072C9","Sky","M7.39 13.66c0 1.42-.93 2.45-2.82 2.67-1.35.15-3.34-.03-4.29-.15-.03-.15-.07-.34-.07-.49 0-1.25.66-1.52 1.3-1.52.66 0 1.69.12 2.46.12.83 0 1.10-.29 1.10-.56 0-.37-.34-.52-1.01-.64l-1.77-.34C.79 12.45 0 11.42 0 10.34c0-1.32.93-2.45 2.80-2.65 1.40-.15 3.12.02 4.05.12.02.17.05.32.05.49 0 1.25-.66 1.52-1.28 1.52-.49 0-1.23-.10-2.09-.10-.88 0-1.23.25-1.23.54 0 .32.34.44.88.54l1.72.32c1.74.29 2.48 1.3 2.48 2.53m3.09 1.52c0 .76-.29 1.20-1.79 1.20-.20 0-.37-.03-.54-.05V6.22c0-.76.27-1.57 1.77-1.57.20 0 .39.02.56.05zm6.08 3.93c.20.10.59.22 1.10.24.86.03 1.32-.32 1.69-1.08L24 7.91a2.5 2.5 0 0 0-.96-.22c-.59 0-1.40.12-1.91 1.32l-1.50 3.53-2.94-4.81c-.20-.05-.66-.15-1.01-.15-1.03 0-1.62.39-2.23 1.03l-2.87 3.14 2.31 3.63c.42.66.98 1.01 1.89 1.01.59 0 1.10-.15 1.32-.24l-2.77-4.20 1.96-2.09 3.24 5.08Z"],
  ["rtl",/\brtl/i,"FA002E","RTL+","M0 9.89v4.22h7.50V9.89H0zm8.25 0v4.22h7.5V9.89h-7.5zm8.25 0v4.22H24V9.89h-7.50zm-14.37.97H4.12c.61 0 .94.28.94.73 0 .40-.25.66-.69.72l.98.82h-.75l-.93-.80H2.66v.80h-.52v-2.28zm8.28 0h3.16v.45H12.26v1.83h-.52v-1.83h-1.32v-.45zm8.41 0h.52v1.83h2.32v.45h-2.84v-2.28zm-16.18.43v.63H4.06c.33 0 .48-.10.48-.32 0-.21-.15-.32-.48-.32H2.66z"],
  ["audible",/audible/i,"F8991C","Audible","M12.01 17.36L24 9.88v2.03l-11.99 7.51L0 11.91V9.89l12.01 7.48zm0-9.38c-2.71 0-5.08 1.36-6.45 3.47.11-.11.17-.17.29-.25 3.37-2.80 8.24-2.17 10.88 1.36l1.76-1.12c-1.39-2.04-3.79-3.45-6.48-3.45m0 3.47a4.39 4.39 0 0 0-3.55 1.82 3.60 3.60 0 0 1 2.14-.70c1.30 0 2.46.67 3.23 1.79l1.68-1.04c-.73-1.16-2.03-1.87-3.50-1.87M3.90 8.41c4.94-3.90 11.93-2.84 15.65 2.34l.03.03 1.82-1.13a11.21 11.21 0 0 0-9.39-5.08c-3.90 0-7.37 2.00-9.39 5.08.36-.41.82-.90 1.28-1.25"],
  ["deezer",/deezer/i,"A238FF","Deezer","M.69 10.02c.38 0 .69-1.26.69-2.81 0-1.55-.31-2.81-.69-2.81C.31 4.41 0 5.67 0 7.22s.31 2.81.69 2.81ZM21.04 1.56c-.36 0-.68.81-.91 2.10C19.77 1.45 19.18 0 18.53 0c-.78 0-1.46 2.04-1.78 5-.31-2.16-.79-3.54-1.32-3.54-.74 0-1.39 2.70-1.62 6.47-.44-1.93-1.08-3.15-1.79-3.15s-1.35 1.21-1.79 3.15c-.24-3.76-.87-6.46-1.63-6.46-.54 0-1.01 1.38-1.32 3.54C6.94 2.04 6.26 0 5.47 0c-.66 0-1.25 1.45-1.60 3.67-.22-1.29-.55-2.10-.91-2.10-.68 0-1.22 2.81-1.22 6.27 0 3.47.55 6.27 1.22 6.27.28 0 .54-.48.74-1.27.32 2.93.996 4.94 1.78 4.94.61 0 1.14-1.20 1.51-3.11.25 3.62.88 6.20 1.60 6.20.46 0 .88-1.02 1.19-2.68C10.14 21.6 11 24 12.00 24c1.00 0 1.86-2.4 2.23-5.82.31 1.65.73 2.68 1.19 2.68.73 0 1.35-2.57 1.60-6.20.36 1.91.9 3.11 1.51 3.11.78 0 1.46-2.01 1.77-4.94.21.80.46 1.27.74 1.27.68 0 1.22-2.81 1.22-6.27-.01-3.46-.55-6.27-1.23-6.27ZM23.31 10.02c.38 0 .69-1.26.69-2.81 0-1.55-.31-2.81-.69-2.81-.38 0-.69 1.26-.69 2.81s.31 2.81.69 2.81Z"],
  ["playstation",/playstation|\bps ?plus\b/i,"0070D1","PlayStation","M8.98 2.60v17.55l3.92 1.26V6.69c0-.69.30-1.15.79-.99.64.18.76.81.76 1.50v5.88c2.44 1.19 4.36-.00 4.36-3.15 0-3.24-1.13-4.67-4.44-5.83-1.31-.45-3.73-1.19-5.39-1.50zm4.66 16.24l6.30-2.27c.71-.26.83-.63.25-.82-.59-.19-1.64-.14-2.36.12l-4.21 1.5V14.98l.24-.09s1.20-.42 2.91-.61c1.70-.18 3.79.03 5.44.66 1.85.60 2.04 1.47 1.58 2.07-.47.6-1.62 1.04-1.62 1.04l-8.54 3.11V18.86zM1.81 18.6c-1.9-.55-2.21-1.67-1.35-2.32.80-.59 2.16-1.05 2.16-1.05l5.62-2.01v2.31L4.21 17c-.70.27-.82.63-.24.83.59.20 1.64.15 2.34-.12L8.25 17v2.07c-.12.03-.26.04-.39.07-1.94.33-4.00.20-6.04-.48z"],
  ["google",/\bgoogle\b/i,"4285F4","Google","M12.48 10.92v3.28h7.84c-.24 1.84-.85 3.19-1.79 4.13-1.15 1.15-2.93 2.4-6.05 2.4-4.83 0-8.6-3.89-8.6-8.72s3.77-8.72 8.6-8.72c2.6 0 4.51 1.03 5.91 2.35l2.31-2.31C18.75 1.44 16.13 0 12.48 0 5.87 0 .31 5.39.31 12s5.56 12 12.17 12c3.57 0 6.27-1.17 8.37-3.36 2.16-2.16 2.84-5.21 2.84-7.67 0-.76-.05-1.47-.17-2.05H12.48z"],
  ["dropbox",/dropbox/i,"0061FF","Dropbox","M6 1.81L0 5.63l6 3.82 6.00-3.82L6 1.81zM18 1.81l-6 3.82 6 3.82 6-3.82-6-3.82zM0 13.27l6 3.82 6.00-3.82L6 9.45l-6 3.82zM18 9.45l-6 3.82 6 3.82 6-3.82-6-3.82zM6 18.37l6.00 3.82 6-3.82-6-3.82L6 18.37z"],
  ["deutschebahn",/deutsche ?bahn|bahncard|\bdb\b/i,"F01414","Deutsche Bahn","M21.6 3.6H2.4C1.08 3.6 0 4.68 0 6v12c0 1.32 1.08 2.4 2.4 2.4h19.2c1.32 0 2.4-1.08 2.4-2.42V6c0-1.32-1.08-2.4-2.4-2.4zm.65 14.38c.02.36-.26.67-.65.70H2.4c-.36 0-.65-.31-.65-.67V6a.67.67 0 0 1 .62-.70H21.6c.36 0 .65.31.65.67v12zM7.34 6.50H3.31v10.99h4.03c3.34-.02 4.42-2.38 4.42-5.54 0-3.67-1.56-5.45-4.42-5.45zm-.46 9.22h-.94V8.23h.53c2.38 0 2.62 1.73 2.62 3.94 0 2.42-.82 3.55-2.21 3.55zm11.83-3.98c1.13-.34 1.90-1.37 1.92-2.57 0-.24-.05-2.69-3.14-2.69h-4.58v10.99H16.8c1.03 0 4.25 0 4.25-3.10 0-.74-.34-2.21-2.33-2.64zm-2.35-3.53c1.18 0 1.66.41 1.66 1.32 0 .72-.53 1.32-1.44 1.32h-1.03v-2.64h.82zm.24 7.51h-1.08v-2.83h1.15c1.37 0 1.70.79 1.70 1.42 0 1.42-1.34 1.42-1.78 1.42z"],
  ["hellofresh",/hello ?fresh/i,"99CC33","HelloFresh","M9.79 22.23c-.97-.10-2.00-.33-3.04-.76-.59-.25-1.17-.58-1.21-.61-.36-.21-.66-.46-1.21-.73-.70-.34-1.38-.53-2.11-.61-.98-.07-1.04.01-1.32-.07-.17-.05-.32-.12-.49-.28-.05-.05-.13-.13-.16-.18-.13-.18-.17-.33-.19-.40-.03-.10-.04-.16-.04-.33 0-.16.02-.24.04-.31.08-.28.17-.34.43-.85.33-.65.52-1.28.62-1.96a5.73 5.73 0 0 0 .06-1.02c-.01-.51-.04-.61-.04-1.04-.00-1.25.24-2.35.55-3.29.21-.61.39-1.01.60-1.43.58-1.16 1.50-2.48 2.94-3.69.77-.65 1.97-1.50 3.55-2.12 1.34-.53 2.52-.70 3.06-.76.66-.09 1.81-.12 2.98.05.9966.15 2.24.49 3.51 1.2.43.24.68.44 1.01.63.81.47 1.65.71 2.45.80.42.05 1.06.00 1.30.07.15.04.26.09.39.18.11.08.36.28.49.65.06.18.12.61-.10.99-.04.06-.11.18-.16.27-.05.08-.14.26-.21.40-.66 1.37-.65 2.55-.60 3.26.05.84.05 2.23-.54 3.96-.10.30-.34.93-.70 1.61-.83 1.55-1.88 2.63-2.54 3.23-1.47 1.32-2.96 2.04-3.93 2.40-.90.34-1.58.51-2.30.63-.69.12-1.82.24-3.08.12z"],
  ["bmw",/\bbmw\b/i,"0066B1","BMW","M12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12S18.63 0 12 0zm0 .78C18.20.78 23.22 5.80 23.22 12c0 6.20-5.02 11.22-11.22 11.22C5.80 23.22.78 18.20.78 12S5.80.78 12 .78zm-.68.63c-.33.01-.66.04-.99.08l-.11 2.94a9.95 9.95 0 0 1 .71-.09l.07-1.99-.01-.14.04.13.66 1.49h.61l.66-1.49.04-.13-.01.14.07 1.99c.23.02.47.05.71.09l-.11-2.94a14.75 14.75 0 0 0-.99-.08l-.65 1.63-.02.12-.02-.12-.66-1.63zm6.70 1.82l-1.54 2.43c.20.15.45.37.62.52l1.45-.75.09-.07-.07.09-.75 1.45c.16.17.40.46.53.63l2.43-1.54a16.14 16.14 0 0 0-.46-.57L18.78 6.44l-.10.09.08-.12.68-1.36-.48-.48-1.36.68-.12.08.09-.11 1.02-1.54c-.18-.15-.35-.29-.57-.46zM5.5 3.79c-.36.04-.64.28-1.39 1.13a18.97 18.97 0 0 0-.76.91l2.07 1.97c.69-.76.97-1.04 1.51-1.61.38-.41.6-.87.22-1.32-.21-.24-.56-.29-.85-.17l-.03.01.01-.03a.7.7 0 0 0-.24-.73.72.72 0 0 0-.54-.15zm.01.61c.14-.04.28.06.31.2.03.14-.06.27-.15.38-.22.25-1.03 1.10-1.03 1.10l-.40-.38c.42-.51.86-.97 1.06-1.16a.55.55 0 0 1 .22-.14zM12 4.88a7.11 7.11 0 0 0-7.08 6.39v.00a7.12 7.12 0 0 0 8.52 7.70 7.11 7.11 0 0 0 5.68-6.97A7.12 7.12 0 0 0 12 4.88v-.00zm-5.54.24c.05 0 .10.01.14.04.09.06.13.16.11.26-.03.12-.13.23-.20.32l-1.04 1.12-.42-.4s.79-.83 1.04-1.10c.10-.11.17-.17.24-.20a.33.33 0 0 1 .14-.04zM12 5.82A6.17 6.17 0 0 1 18.18 12H12v6.18A6.17 6.17 0 0 1 5.82 12H12V5.82Z"],
  ["volkswagen",/volkswagen|\bvw\b/i,"151F5D","Volkswagen","M12 0C5.36 0 0 5.36 0 12S5.36 24 12 24 24 18.64 24 12 18.64 0 12 0M12 1.41C13.2 1.41 14.36 1.63 15.43 2L12.13 9.13C12.09 9.17 12.09 9.26 12 9.26S11.91 9.17 11.87 9.13L8.57 2C9.64 1.63 10.8 1.42 12 1.42M6.9 2.74L10.72 10.97C10.8 11.14 10.89 11.19 11 11.19H13C13.12 11.19 13.2 11.14 13.29 10.97L17.06 2.74C18.64 3.64 20 4.93 20.96 6.47L15.6 16.84C15.56 16.93 15.5 16.97 15.47 16.97C15.39 16.97 15.39 16.89 15.34 16.84L13.29 12.3C13.2 12.13 13.12 12.09 13 12.09H11C10.89 12.09 10.8 12.13 10.71 12.3L8.66 16.84C8.61 16.89 8.62 16.97 8.53 16.97C8.44 16.97 8.44 16.89 8.4 16.84L3 6.47C3.94 4.93 5.32 3.64 6.9 2.74M2.06 8.53L8.23 20.53C8.31 20.7 8.4 20.83 8.62 20.83C8.83 20.83 8.91 20.7 9 20.53L11.87 14.14C11.91 14.06 11.96 14 12 14C12.09 14 12.09 14.1 12.13 14.14L15.04 20.53C15.13 20.7 15.21 20.83 15.43 20.83C15.64 20.83 15.73 20.7 15.81 20.53L22 8.53C22.37 9.6 22.59 10.76 22.59 12C22.54 17.79 17.79 22.59 12 22.59C6.21 22.59 1.46 17.79 1.46 12C1.46 10.8 1.67 9.65 2.06 8.53Z"],
  ["audi",/\baudi\b/i,"BB0A30","Audi","M19.85,7.85c-0.99,0-1.90,0.35-2.62,0.93c-0.71-0.58-1.62-0.93-2.62-0.93 c-0.99,0-1.90,0.35-2.62,0.93c-0.71-0.58-1.62-0.93-2.62-0.93c-0.99,0-1.90,0.35-2.62,0.93 c-0.71-0.58-1.62-0.93-2.62-0.93C1.86,7.85,0,9.71,0,12s1.86,4.15,4.15,4.15c0.99,0,1.90-0.35,2.62-0.93 c0.71,0.58,1.62,0.93,2.62,0.93c0.99,0,1.90-0.35,2.62-0.93c0.71,0.58,1.62,0.93,2.62,0.93 c0.99,0,1.90-0.35,2.62-0.93c0.71,0.58,1.62,0.93,2.62,0.93C22.14,16.15,24,14.29,24,12S22.14,7.85,19.85,7.85z M17.23,13.87c-0.38-0.53-0.60-1.17-0.60-1.87c0-0.70,0.22-1.34,0.60-1.87c0.38,0.53,0.60,1.17,0.60,1.87 C17.83,12.70,17.61,13.34,17.23,13.87z M12,13.87c-0.38-0.53-0.60-1.17-0.60-1.87c0-0.70,0.22-1.34,0.60-1.87 c0.38,0.53,0.60,1.17,0.60,1.87C12.60,12.70,12.38,13.34,12,13.87z M6.77,13.87C6.39,13.34,6.17,12.70,6.17,12 c0-0.70,0.22-1.34,0.60-1.87C7.14,10.66,7.37,11.30,7.37,12C7.37,12.70,7.14,13.34,6.77,13.87z M0.94,12 c0-1.77,1.44-3.21,3.21-3.21c0.74,0,1.41,0.25,1.96,0.67C5.56,10.15,5.23,11.04,5.23,12 c0,0.96,0.33,1.85,0.88,2.55c-0.54,0.42-1.22,0.67-1.96,0.67C2.38,15.21,0.94,13.78,0.94,12z M7.43,14.55 C7.98,13.85,8.30,12.96,8.30,12c0-0.96-0.33-1.85-0.88-2.55c0.54-0.42,1.22-0.67,1.96-0.67 c0.74,0,1.41,0.25,1.96,0.67c-0.55,0.70-0.88,1.59-0.88,2.55c0,0.96,0.33,1.85,0.88,2.55 c-0.54,0.42-1.22,0.67-1.96,0.67C8.65,15.21,7.97,14.97,7.43,14.55z M12.66,14.55c0.55-0.70,0.88-1.59,0.88-2.55 c0-0.96-0.33-1.85-0.88-2.55c0.54-0.42,1.22-0.67,1.96-0.67s1.41,0.25,1.96,0.67 c-0.55,0.70-0.88,1.59-0.88,2.55c0,0.96,0.33,1.85,0.88,2.55c-0.54,0.42-1.22,0.67-1.96,0.67 C13.88,15.21,13.20,14.97,12.66,14.55z M19.85,15.21c-0.74,0-1.41-0.25-1.96-0.67c0.55-0.70,0.88-1.59,0.88-2.55 c0-0.96-0.33-1.85-0.88-2.55c0.54-0.42,1.22-0.67,1.96-0.67c1.77,0,3.21,1.44,3.21,3.21 S21.62,15.21,19.85,15.21z"],
  ["tesla",/tesla/i,"CC0000","Tesla","M12 5.36l2.48-3.03s4.25.09 8.47 2.05c-1.08 1.64-3.23 2.44-3.23 2.44-.15-1.44-1.15-1.79-4.35-1.79L12 24 8.62 5.03c-3.18 0-4.19.35-4.33 1.79 0 0-2.15-.80-3.23-2.43C5.28 2.43 9.53 2.34 9.53 2.34L12 5.36l-.00.00H12v-.00zm0-3.90c3.42-.03 7.33.53 11.33 2.28.54-.97.67-1.40.67-1.40C19.63.61 15.53.01 12 0 8.47.01 4.38.61 0 2.35c0 0 .20.53.67 1.40C4.67 1.99 8.59 1.44 12 1.46v.00z"],
  ["toyota",/toyota/i,"EB0A1E","Toyota","M12 3.85C5.22 3.85 0 7.30 0 12c0 4.70 5.22 8.15 12 8.15S24 16.70 24 12c0-4.70-5.22-8.15-12-8.15zm7.33 3.84c0 1.08-1.73 1.91-4.49 2.25-.26-2.58-1.00-4.28-1.96-4.91 2.95.18 6.45 1.23 6.45 2.67zM12 16.40c-.96 0-1.75-1.5-1.81-4.39.58.05 1.18.07 1.81.07.63 0 1.23-.03 1.81-.07-.06 2.89-.85 4.39-1.81 4.39zm0-6.31c-.59 0-1.16-.02-1.69-.05.26-1.73.92-3.15 1.69-3.15.77 0 1.43 1.42 1.69 3.15-.54.03-1.10.05-1.69.05zm-.88-5.08c-.96.63-1.71 2.33-1.96 4.92C6.39 9.6 4.67 8.77 4.67 7.69c0-1.44 3.50-2.49 6.45-2.67zM2.04 11.68a5.26 5.26 0 11.05-3.16c.27 1.55 2.52 2.88 5.97 3.37V12c0 3.77.88 6.20 2.09 6.97-5.11-.32-9.11-3.48-9.11-7.29zm10.82 7.29c1.21-.77 2.09-3.20 2.09-6.97v-.12c3.45-.49 5.70-1.83 5.97-3.37a5.26 5.26 0 11.05 3.17c-.00 3.81-4.01 6.97-9.11 7.29z"],
  ["skoda",/[sš]koda/i,"0E3A2F","Škoda","M12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12S18.63 0 12 0Zm0 22.96C5.95 22.96 1.04 18.05 1.04 12 1.04 5.95 5.95 1.04 12 1.04S22.96 5.95 22.96 12 18.05 22.96 12 22.96Zm5.19-7.23-.27.73h-.98c.26-.71 3.58-8.62-2.94-13.98a9.53 9.53 0 0 0-4.05.45c.22.17 2.47 2.03 3.54 4.32l-.31.08c-.59-.64-2.72-2.98-4.74-3.74a9.62 9.62 0 0 0-2.84 2.36c.95.49 3.44 1.97 4.39 3.13-.05.02-.27.14-.27.14-1.74-1.32-4.82-2.00-4.98-2.04a9.51 9.51 0 0 0-1.23 3.61c4.78.96 6.06 3.17 6.28 5.67H7.88l-1.55-.68a.86.86 0 0 0-.25-.05H3.18a9.59 9.59 0 0 0 1.93 2.92h1.23c.11 0 .20-.01.29-.07l1.25-.64h9.04l.27.73a4.84 4.84 0 0 0 2.95-1.47 4.84 4.84 0 0 0-2.95-1.47zm-4.14-.58a1.19 1.19 0 0 1-.50-1.22 1.19 1.19 0 0 1 .93-.93 1.19 1.19 0 0 1 1.22.50c.31.46.26 1.09-.15 1.50-.40.40-1.03.46-1.50.15z"],
  ["seat",/\bseat\b/i,"33302E","SEAT","M0 10.32l23.98 4.46c-.02.66-.06 2.71-.10 3.90-.04 1.42-.35 2.28-.93 2.81-.80.72-1.75.88-4.01 1.01-5.22.29-10.54.25-17.22-.23-.70-.04-.97-.18-1.09-.27-.29-.20-.33-.43-.41-1.60-.06-.80-.16-3.12-.20-3.90 3.10.21 7.85.37 11.71.37.97 0 3.49.02 4.17.02.53 0 1.23-.14 1.58-.70L0 13.22zm.02-1.25c.02-.76.06-2.65.10-3.76.04-1.42.35-2.28.93-2.81.80-.72 1.75-.88 4.01-1.01 5.22-.29 10.54-.25 17.22.23.70.04.97.18 1.09.27.29.20.33.43.41 1.60.04.68.14 2.49.18 3.47-2.30-.12-6.21-.31-9.60-.35-3.39-.04-6.45.02-6.82.06-.74.10-1.09.45-1.19.59L24 10.63v2.57Z"],
  ["opel",/\bopel\b/i,"F7FF14","Opel","M12.29 4.57a7.46 7.46 0 0 0-7.34 5.01h.57a6.93 6.93 0 0 1 6.48-4.49 6.92 6.92 0 0 1 6.92 6.92c0 .12 0 .23-.01.35l.53.06c0-.13.01-.27.01-.4a7.46 7.46 0 0 0-7.17-7.45zM.87 10.11 0 10.57l13.25 1.44 3.63-1.89H.87zm3.68 1.48v.41a7.46 7.46 0 0 0 14.50 2.44h-.57a6.92 6.92 0 0 1-6.47 4.49 6.93 6.93 0 0 1-6.92-6.93v-.35l-.53-.06zm6.19.41-3.63 1.90h16.01l.87-.45v-.01l-13.25-1.44zm13.25 1.44H24l-.00-.01v.01z"],
  ["hyundai",/hyundai/i,"002C5E","Hyundai","M12 18.16c-6.63 0-12-2.76-12-6.16 0-3.40 5.37-6.16 12-6.16 6.63 0 12 2.76 12 6.16 0 3.40-5.37 6.16-12 6.16zM7.60 7.17C3.70 7.98.97 9.83.97 11.98c0 1.19.84 2.29 2.25 3.18.12.07.19.09.25.08.10-.01.16-.07.20-.15.03-.05.06-.12.10-.20.46-1.08 2.08-4.83 4.20-7.38a1.18 1.18 0 0 0 .10-.15c.05-.08.04-.15.00-.19-.06-.06-.22-.07-.48-.02zM9.74 8.90c-1.17 2.85 1.05 2.50 1.65 2.36 1.02-.23 1.99-.61 2.77-.93 2.22-.89 3.40-1.78 3.79-2.12a1.98 1.98 0 0 0 .11-.10c.06-.06.10-.12.10-.20 0-.09-.08-.17-.24-.22-.01-.00-.05-.02-.06-.03-1.70-.54-3.72-.86-5.90-.86-.02 0-.06-.00-.12 0-.26.01-.55.07-.79.19-.78.40-1.12 1.42-1.31 1.90zm10.59.00c-.03.05-.06.12-.10.20-.46 1.08-2.08 4.83-4.20 7.37-.05.06-.08.10-.10.15-.05.08-.04.15 0 .19.06.06.22.07.47.02 3.90-.81 6.63-2.66 6.63-4.81 0-1.19-.84-2.29-2.25-3.17-.12-.07-.19-.09-.25-.08-.10.01-.16.07-.20.15zM14.26 15.10c1.17-2.85-1.05-2.49-1.65-2.36-1.02.23-2.00.61-2.78.92-2.22.89-3.40 1.78-3.79 2.12-.05.04-.08.07-.11.10-.06.06-.10.12-.10.20 0 .09.08.17.24.22.01.00.05.02.07.03 1.70.54 3.72.86 5.9.86.02 0 .06.00.12 0 .26-.01.55-.07.79-.19.78-.41 1.12-1.42 1.31-1.90z"],
  ["kia",/\bkia\b/i,"05141F","Kia","M13.92 14.18c0 .05.01.07.04.07a.12.12 0 0 0 .06-.02l7.48-4.85a.72.72 0 0 1 .43-.13h1.64c.25 0 .42.17.42.42v3.14c0 .38-.08.6-.42.80l-1.99 1.2a.14.14 0 0 1-.07.02c-.02 0-.05-.02-.05-.09v-3.66c0-.04-.01-.07-.04-.07a.11.11 0 0 0-.06.02l-5.47 3.55a.73.73 0 0 1-.42.13h-3.62c-.25 0-.42-.17-.42-.42V9.76c0-.03-.01-.06-.04-.06a.12.12 0 0 0-.06.02L7.73 11.88c-.04.02-.05.04-.05.06 0 .01.01.03.03.06l2.58 2.58c.03.03.06.06.06.09 0 .02-.04.04-.08.04H7.94c-.18 0-.32-.03-.42-.13l-1.56-1.56a.07.07 0 0 0-.05-.02.10.10 0 0 0-.05.01l-2.61 1.57a.72.72 0 0 1-.42.12H.42C.17 14.7 0 14.53 0 14.28v-3.08c0-.38.08-.6.42-.8L2.43 9.19a.10.10 0 0 1 .05-.02c.03 0 .05.03.05.1V13.4c0 .04.01.06.04.06a.14.14 0 0 0 .06-.02L9.41 9.36a.73.73 0 0 1 .45-.12h3.65c.25 0 .42.17.42.42l-.00 4.52z"],
  ["renault",/renault/i,"FFCC33","Renault","M17.46 11.99l-4.10-7.69-.92 1.71 3.21 5.99-5.48 10.28L4.69 11.99 11.10 0H9.27L2.88 11.99 9.27 24h1.81zm3.65 0L14.71 0h-1.81L6.52 11.99l4.12 7.71.90-1.71-3.19-6.00 5.46-10.26L19.29 11.99 12.90 24h1.81Z"],
  ["fiat",/\bfiat\b/i,"941711","Fiat","M21.18 6.25c.49 1.15.73 2.44.73 3.96 0 .82-.07 1.69-.21 2.67-.29 2.01-1.05 4.11-1.75 5.49-.11.22-.20.37-.39.53-.32.28-.60.35-.71.29-.08-.05-.13-.30-.11-.67.01-.32.09-.55.20-.92a36.26 36.26 0 0 0 1.2-5.42c.39-2.66.37-5.06-.20-6.52a2.22 2.22 0 0 0-.22-.43c-.06-.09-.11-.14-.11-.14-1.18-1.18-4.37-1.78-7.56-1.78-3.19 0-6.38.59-7.56 1.78 0 0-.04.04-.11.14a2.12 2.12 0 0 0-.22.43c-.57 1.46-.59 3.86-.20 6.52.26 1.81.67 3.72 1.23 5.50.10.31.16.52.17.84.02.37-.03.62-.11.67-.10.06-.39-.01-.71-.29-.23-.20-.34-.41-.49-.70-.68-1.39-1.39-3.40-1.67-5.32a18.88 18.88 0 0 1-.21-2.67c0-1.51.24-2.81.73-3.95.37-.86.98-1.58 1.78-2.08a13.89 13.89 0 0 1 6.53-2.12 13.9 13.9 0 0 1 .81-.03h.02c.27 0 .55.01.82.03 2.28.14 4.54.87 6.53 2.12a4.58 4.58 0 0 1 1.78 2.08zm-4.76 14.53c-.09.02-.36.08-.63.16-.24.07-.48.12-.60.14a16.51 16.51 0 0 1-3.12.28h-.03c-1.12 0-2.18-.10-3.11-.28a9.23 9.23 0 0 1-.56-.13 14.99 14.99 0 0 0-.60-.15c-.42-.10-.80-.16-.82-.08-.03.09.16.29.40.47.06.04.20.14.36.22.15.07.32.13.39.15 1.10.35 2.35.50 3.94.50h.02c1.56 0 2.79-.14 3.88-.48.37-.12.59-.21.85-.42.22-.17.39-.35.36-.44-.02-.07-.35-.02-.73.06zm-2.51-10.31c-.14-.81-.32-1.43-.52-1.85l-.00-.00h-.02l-.68-.01h-.01l-.03 3.00h1.43l-.00-.01c0-.01-.06-.52-.17-1.13zm5.76 1.69c-.32 2.23-.88 4.62-1.66 6.70-.13.35-.25.48-.53.7a6.23 6.23 0 0 1-2.43 1.03c-.90.17-1.91.27-2.97.27h-.03a15.66 15.66 0 0 1-2.97-.27 6.23 6.23 0 0 1-2.43-1.03c-.28-.22-.40-.35-.53-.7-.78-2.08-1.34-4.47-1.66-6.70-.37-2.58-.35-4.85.18-6.20.07-.17.14-.29.19-.37.05-.07.08-.1.08-.1 1.07-1.07 4.06-1.65 7.16-1.65 3.10 0 6.09.58 7.16 1.65 0 0 .03.03.08.1.05.08.12.20.19.37.53 1.35.55 3.63.18 6.20zM8.90 7.57L6.22 7.55l.27 9.34 1.12.01-.02-4.25h1.01v-1.10H7.59V8.66h1.31V7.56zm1.88-.02l-1.36.00.18 9.35h1.16l.03-9.35zm3.45.01h-2.73l.11 9.33h1.09l.01-4.22h1.42l.00.01c.13.80.14 4.17.14 4.21v.01h1.06l.01-.48c.05-2.42.13-6.47-1.11-8.86zm4.32-.01l-3.34.01v1.08h.998v.01l-.04 8.25h1.13l.28-8.26h.98v-1.09zM23.98 12c0 6.62-5.37 12-11.98 12C5.40 24 .03 18.62.03 12S5.40 0 12 0c6.60 0 11.98 5.38 11.98 12zm-.33-.01C23.64 5.56 18.42.33 12.00.33 5.64.33.46 5.46.36 11.81a1.71 1.71 0 0 1 .68-.78c.66-.39.83-1.39.89-1.98l.01-.06c-.04.40-.07.79-.07 1.22 0 .83.07 1.72.21 2.71.41 2.9 1.81 6.01 2.64 6.96l.05.05.19.20.01.01c2.01 1.65 3.86 2.23 7.06 2.23h.02c3.20 0 5.05-.58 7.06-2.23l.01-.01.18-.20.05-.06c.83-.95 2.23-4.06 2.64-6.96.14-.99.21-1.88.21-2.71 0-.45-.02-.89-.06-1.31l.01.01c.06.60.38 2.14.995 2.59.21.15.38.32.50.50z"],
  ["mini",/\bmini\b/i,"000000","MINI","M0 9.17h7.56c.48-.75 1.11-1.34 1.89-1.78.78-.44 1.63-.66 2.55-.66.92 0 1.77.22 2.55.66.79.44 1.42 1.03 1.89 1.78H24l-.75.75h-6.40a4.28 4.28 0 0 1 .30.89h5.23l-.75.75h-4.37c.01.19.02.34.02.44 0 .10-.01.25-.02.44h3.49l-.75.75h-2.86a4.07 4.07 0 0 1-.30.88h2.26l-.76.75H16.44c-.47.75-1.10 1.34-1.89 1.79-.79.44-1.64.67-2.55.67-.92 0-1.77-.22-2.55-.66-.78-.44-1.41-1.04-1.89-1.79H5.64l-.74-.75h2.26a4.09 4.09 0 0 1-.30-.88H4.01l-.76-.75h3.49c-.01-.19-.02-.34-.02-.44 0-.10.01-.25.02-.44h-4.36l-.76-.75h5.24a4.31 4.31 0 0 1 .30-.89H.75zm7.84 1.07c-.24.56-.36 1.14-.36 1.75 0 .61.12 1.20.36 1.75.24.56.56 1.04.96 1.44.40.41.88.73 1.44.97.56.24 1.14.36 1.75.36.61 0 1.20-.12 1.75-.36.56-.24 1.04-.56 1.44-.97.40-.41.72-.89.97-1.44.24-.56.36-1.14.36-1.75 0-.61-.12-1.20-.36-1.75-.24-.56-.56-1.04-.97-1.44-.40-.40-.88-.72-1.44-.96-.56-.24-1.14-.36-1.75-.36-.61 0-1.20.12-1.75.36-.56.24-1.04.56-1.44.96-.40.40-.72.88-.96 1.44zm.55 2.94h.47l-.01-1.77.57 1.77.52-.00.56-1.76v1.76h.50v-2.38l-.70-.00-.60 1.90-.61-1.89-.67-.00zm3.13 0h.50v-2.38h-.50zm1.03 0h.48v-1.71l.95 1.71h.58v-2.38h-.47v1.72l-.95-1.72h-.58zm2.55 0h.49v-2.38h-.49z"],
  ["volvo",/volvo/i,"003057","Volvo","M10.87 12.58h.49l-.00-1.45h-.49v-.32h1.94v.32h-.48v1.45h.45c.41 0 .69-.27.69-.65h.32v.97h-2.91v-.33zm4.31.33h1.13l.96-1.78h.48v-.32h-1.45v.32h.42l-.70 1.29-.71-1.29h.51l-.00-.32h-2.10v.32h.48l.98 1.78zM5.07 10.81H2.97v.32h.48l.98 1.78h1.13l.96-1.78h.48v-.32h-1.45v.32h.42l-.7 1.29-.71-1.29h.51v-.32zm3.71-.04c.97 0 1.50.49 1.50 1.10 0 .62-.49 1.11-1.49 1.11-.999 0-1.50-.49-1.50-1.11 0-.61.52-1.10 1.49-1.10zm.02.33c-.33-.01-.53.35-.53.75-.01.39.15.78.51.79.37.01.52-.39.53-.77.01-.41-.17-.76-.50-.77zm10.74-.33c.97 0 1.50.49 1.50 1.10 0 .62-.49 1.11-1.49 1.11-1 0-1.50-.49-1.50-1.11 0-.61.52-1.10 1.49-1.10zm-.52 1.08c-.01.39.15.78.51.79.37.01.52-.39.53-.77.01-.41-.17-.76-.50-.77-.33-.01-.53.35-.53.75zm2.86-6.67L20.66 6.4A10.26 10.26 0 0 1 22.31 12c0 5.69-4.62 10.31-10.31 10.31S1.69 17.69 1.69 12 6.31 1.69 12 1.69c2.07 0 4.00.61 5.61 1.66l1.22-1.22A11.94 11.94 0 0 0 12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12c0-2.53-.79-4.88-2.13-6.82zM18.04.47v.34c.73.39 1.41.86 2.05 1.38l-1.71 1.71a10.29 10.29 0 0 1 1.74 1.73l1.71-1.71c.52.64.99 1.32 1.38 2.04h.33V.47h-5.49z"],
  ["nissan",/nissan/i,"C3002F","Nissan","M20.58 14.96l-.01.03c-1.25 3.64-4.68 6.09-8.56 6.09-3.88 0-7.32-2.45-8.56-6.09l-.01-.03H.71v.33l1.13.13c.7.08.85.39 1.04.78l.05.10c1.64 3.50 5.20 5.75 9.08 5.75 3.88 0 7.44-2.26 9.08-5.75l.05-.10c.19-.39.34-.7 1.04-.78l1.13-.13v-.33zM3.44 9.01c1.25-3.64 4.69-6.09 8.56-6.09 3.88 0 7.32 2.45 8.56 6.09l.01.03h2.73v-.33l-1.13-.13c-.7-.08-.85-.39-1.04-.78l-.05-.10C19.45 4.22 15.88 1.96 12.01 1.96c-3.88 0-7.44 2.26-9.08 5.75l-.05.10c-.19.39-.34.7-1.04.78l-1.13.13v.33h2.72zm13.86 1.59l-1.74 2.79h.75l.31-.5h2.03l.31.5h.75l-1.74-2.79zm1.03 1.77h-1.40l.7-1.12zm2.81-1.07l2.07 2.10H24v-2.79h-.61v2.08l-2.06-2.08h-.80v2.79h.62zM0 13.39h.62v-2.10l2.08 2.10h.78v-2.79h-.62v2.08L.80 10.60H0zm4.84-2.79h.62v2.79h-.62zm4.49 2.20c-.02.01-.10.01-.12.01H6.74v.57h2.5c.02 0 .17 0 .20-.01.51-.05.74-.47.74-.84 0-.38-.24-.79-.70-.83-.09-.01-.17-.01-.2-.01H7.64a.83.83 0 0 1-.18-.01c-.13-.03-.18-.15-.18-.24 0-.09.05-.2.18-.24a.68.68 0 0 1 .17-.01h2.36v-.56H7.6c-.1 0-.18.00-.24.01a.79.79 0 0 0-.69.81c0 .34.21.74.69.81.09.01.20.01.26.01H9.2c.03 0 .1 0 .11.01.18.02.24.16.24.28a.26.26 0 0 1-.23.27zm4.66 0c-.02.01-.10.01-.13.01H11.4v.57h2.5c.02 0 .17 0 .20-.01.51-.05.74-.47.74-.84 0-.38-.24-.79-.70-.83-.09-.01-.17-.01-.2-.01H12.3a.83.83 0 0 1-.18-.01c-.13-.03-.18-.15-.18-.24 0-.09.05-.2.18-.24a.68.68 0 0 1 .17-.01h2.36v-.56h-2.40c-.1 0-.18.00-.24.01a.79.79 0 0 0-.69.81c0 .34.21.74.69.81.09.01.20.01.26.01h1.59c.03 0 .1 0 .11.01.18.02.24.16.24.28a.27.27 0 0 1-.23.27Z"],
  ["mazda",/mazda/i,"101010","Mazda","M12.00 12.88c-.04 0-.10-.05-.22-.26a7.53 7.53 0 00-1.98-2.35A8.26 8.26 0 007.7 9.06a17.95 17.95 0 00-.34-.14c-1.01-.4-2.06-.81-3.04-1.38A8.98 8.98 0 014 7.36c.19-.34.42-.67.67-.96a6.05 6.05 0 11.25-1.13 7.13 7.13 0 11.62-.81c1.22-.43 2.68-.65 4.46-.65 1.78.00 3.24.21 4.46.65a7.10 7.10 0 11.62.81c.47.32.89.70 1.25 1.13.25.30.47.62.67.96-.10.06-.21.13-.32.19-.98.56-2.02.98-3.04 1.38l-.34.14a8.26 8.26 0 00-2.1 1.20 7.52 7.52 0 00-1.98 2.35c-.12.21-.19.26-.22.26m0 7.07c-1.54-.00-2.80-.13-3.83-.39-1.01-.25-1.85-.64-2.58-1.19a5.79 5.79 0 01-1.39-1.54 7.61 7.61 0 01-.81-1.77 10.30 10.30 0 01-.47-2.98c0-.67.05-1.31.14-1.90 1.11.60 2.15.90 3.08 1.16l.21.06c1.29.37 2.31.86 3.13 1.49.47.37.89.79 1.23 1.26.37.51.66 1.09.88 1.73.10.29.2.47.40.47.21 0 .31-.18.41-.47a6.12 6.12 0 12.11-2.99c.82-.63 1.84-1.12 3.13-1.49l.22-.06c.93-.27 1.97-.56 3.08-1.16.09.59.14 1.23.14 1.9 0 .46-.05 1.66-.47 2.98a7.63 7.63 0 01-.81 1.77 5.79 5.79 0 01-1.40 1.54c-.72.55-1.56.94-2.57 1.19-1.03.26-2.29.39-3.83.39m9.69-14.56c-1.91-2.05-4.99-2.99-9.69-3.00-4.7.01-7.78.94-9.69 2.99C.89 6.91 0 9.02 0 11.87c0 1.58.39 5.6 3.56 7.68 1.9 1.24 4.35 2.05 8.44 2.05 4.08-.01 6.54-.81 8.44-2.05C23.61 17.47 24 13.45 24 11.87c0-2.85-.90-4.97-2.31-6.48Z"],
  ["honda",/honda/i,"E40521","Honda","M23.90 6.87c-.33-3.22-2.47-3.90-4.35-4.20-.95-.16-2.63-.3-3.72-.34-.95-.06-3.17-.09-3.83-.09-.66 0-2.89.03-3.83.09-1.08.04-2.77.18-3.72.34C2.56 2.98.42 3.66.09 6.87c-.08.88-.1 2.02-.09 3.25.03 2.03.2 3.41.3 4.36.07.66.34 2.62.69 3.64.48 1.40.92 1.80 1.42 2.22.94.76 2.47.996 2.79 1.06 1.73.31 5.24.37 6.78.37 1.54 0 5.05-.05 6.78-.37.33-.06 1.86-.29 2.79-1.06.51-.42.95-.83 1.42-2.22.35-1.02.63-2.98.70-3.64.1-.96.28-2.33.30-4.36.04-1.23.01-2.37-.08-3.25m-1.18 5.4c-.19 2.57-.42 4.10-.75 5.22-.29.98-.64 1.62-1.17 2.09-.87.79-2.06.96-2.76 1.06-1.51.23-4.05.3-6.06.3-2.00 0-4.54-.08-6.06-.3-.70-.1-1.89-.27-2.76-1.06-.52-.47-.88-1.13-1.16-2.09-.33-1.10-.56-2.65-.75-5.22-.11-1.54-.09-4.05.08-5.4.26-2.01 1.25-3.02 3.39-3.40.996-.18 2.34-.31 3.61-.37 1.02-.07 2.7-.1 3.64-.09.94-.01 2.62.03 3.64.09 1.27.06 2.61.19 3.61.37 2.14.38 3.14 1.40 3.39 3.40.20 1.34.23 3.86.11 5.4m-5.20-8.39c-.55 2.46-.77 3.59-1.22 5.37-.43 1.72-.77 3.30-1.33 4.07-.59.78-1.36.95-1.89 1.01-.28.03-.48.04-1.07.05-.60 0-.80-.02-1.07-.05-.53-.06-1.31-.23-1.89-1.01-.58-.77-.91-2.35-1.33-4.06-.47-1.77-.68-2.91-1.24-5.37 0 0-.55.02-.80.04-.33.02-.59.05-.87.09.34 5.37.69 11.08 1.13 16.13a21.98 21.98 0 002.39.17c.33-1.27.75-3.02 1.21-3.77.38-.61.97-.68 1.29-.72.52-.07.96-.08 1.17-.08.2-.01.64 0 1.17.08.33.05.92.11 1.29.72.47.75.88 2.5 1.21 3.77 0 0 .36-.01 1.17-.05.41-.02.82-.06 1.23-.12.46-5.39.79-10.73 1.13-16.13-.28-.04-.54-.07-.87-.09-.23-.02-.79-.04-.79-.04z"]
];
function logoVon(name){
  if(!name)return null;
  var s=String(name).toLowerCase();
  for(var i=0;i<LOGOS.length;i++)if(LOGOS[i][1].test(s))return LOGOS[i];
  return null;
}
/* helle Markenfarbe → dunkles Zeichen, sonst weißes */
function logoHell(hex){
  var r=parseInt(hex.slice(0,2),16)/255,g=parseInt(hex.slice(2,4),16)/255,b=parseInt(hex.slice(4,6),16)/255;
  return 0.2126*r+0.7152*g+0.0722*b>0.6;
}
/* Kachel für einen Anbieter: Markenzeichen auf Markenfarbe, sonst das Symbol der Art */
function anbieterKachel(name,ersatz,cls,groesse){
  var R=logoEintragVon(name);
  if(R)return logoBildKachel(R,ersatz,cls);
  var L=logoVon(name),k=cls||"ai";
  if(!L)return '<span class="'+k+'">'+ersatz+'</span>';
  var px=groesse||22;
  return '<span class="'+k+' logo" style="background:#'+L[2]+';color:'+(logoHell(L[2])?"#231f1a":"#fff")+'" title="'+esc(L[3])+'">'+
    '<svg viewBox="0 0 24 24" width="'+px+'" height="'+px+'" fill="currentColor" aria-hidden="true"><path d="'+L[4]+'"/></svg></span>';
}

/* ================= Hell / Dunkel ================= */
function isDark(){return document.documentElement.classList.contains("dark");}
function applyTheme(dark,ohneMerken){
  if(ohneMerken&&dhAktiv()&&themeWahl()==="auto")dark=DH.nacht();   /* im Haus-Design folgt „Automatisch“ dem Himmel */
  document.documentElement.classList.toggle("dark",!!dark);
  var m=document.querySelector('meta[name="theme-color"]');
  if(m)m.setAttribute("content",dhAktiv()?DH.himmelfarbe():(dark?"#15130f":"#f7f4ef"));
  if(!ohneMerken){try{localStorage.setItem("ahTheme",dark?"dark":"light");}catch(e){}}
  systemLeisten();
}
/* Darstellung (1.24.0): „Automatisch“ folgt dem Gerät und ist Standard; Hell oder Dunkel bleiben fest, wie gewählt */
function themeWahl(){var w=null;try{w=localStorage.getItem("ahTheme");}catch(e){}return w==="dark"||w==="light"?w:"auto";}
function systemDunkel(){try{return !!(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches);}catch(e){return false;}}
function themeSetzen(w){
  if(w==="auto"){try{localStorage.removeItem("ahTheme");}catch(e){}applyTheme(systemDunkel(),true);}
  else applyTheme(w==="dark");
}
(function(){
  try{
    var mt=document.querySelector('meta[name="theme-color"]');if(mt)mt.setAttribute("content",isDark()?"#15130f":"#f7f4ef");
    var mq=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)");if(!mq)return;
    var wechsel=function(){
      if(themeWahl()!=="auto")return;
      applyTheme(mq.matches,true);
    };
    if(mq.addEventListener)mq.addEventListener("change",wechsel);else if(mq.addListener)mq.addListener(wechsel);
  }catch(e){}
})();

/* ================= Routing ================= */
var ROUTES=["start","vertraege","neu","gesundheit","mehr","art","vertrag","einrichten","termine","fristen","kosten","vorschlaege","erledigen","haushalte","haushalt","logos","ablage","dokumente","kikosten","scan","nebenkosten","freigabe","registrierungen","papierkorb","umzug","zentrale","nkanalyse","archiv","formular","suche","geraete"];
/* Adressteil lesen: „+“ bleibt, kaputte %-Folgen bleiben roh statt die Seite zu sprengen */
function urlTeil(s){try{return decodeURIComponent(s);}catch(e){return s;}}
function route(){
  var h=location.hash||"";
  if(h.indexOf("#/")!==0)return {name:"start",params:{}};
  var q=h.slice(2).split("?"),name=q[0]||"start",params={};
  (q[1]||"").split("&").forEach(function(kv){
    if(!kv)return;var i=kv.indexOf("="),k=i<0?kv:kv.slice(0,i),v=i<0?"":kv.slice(i+1);
    params[urlTeil(k)]=urlTeil(v);
  });
  if(ROUTES.indexOf(name)<0)name="start";
  return {name:name,params:params};
}
function go(hash){if(location.hash===hash)render();else location.hash=hash;}
/* Weg merken: führt der Wechsel auf die Seite zurück, von der man kam, steht sie wieder an derselben Stelle */
var WEG_STAPEL=[],WEG_HOEHE={};
/* 1.31.0: WEG_ERSETZT – der nächste Wechsel ersetzt die Seite im Verlauf (location.replace), sie kommt nicht auf den Stapel.
   NEU_ZEICHNEN – ein Seitenwechsel zeichnet immer neu, auch Seiten mit Eingaben (Formular, Suche). */
var WEG_ERSETZT=false,NEU_ZEICHNEN=false;
window.addEventListener("hashchange",function(ev){
  rueckfrageZu(false);closeModal(true);
  /* Formular ohne Speichern verlassen: das Eingetippte bleibt für den Rückweg */
  if(FORM&&$("#vForm"))try{FORM.entwurf=formularEntwurf();}catch(e){}
  var alt="",neu=location.hash||"",y=0,ersetzt=WEG_ERSETZT;WEG_ERSETZT=false;
  try{alt=new URL(ev.oldURL).hash||"";}catch(e){}
  WEG_HOEHE[alt]=window.scrollY||0;
  if(WEG_STAPEL.length&&WEG_STAPEL[WEG_STAPEL.length-1]===neu){WEG_STAPEL.pop();y=WEG_HOEHE[neu]||0;}
  else if(!ersetzt){WEG_STAPEL.push(alt);if(WEG_STAPEL.length>40)WEG_STAPEL.shift();}
  NEU_ZEICHNEN=true;render();window.scrollTo(0,y);if(!y)gruppeSprung();
});

/* ================= Rahmen ================= */
/* Leiste (1.28.0, Variante B): Start · Verträge · ＋ · Dokumente · Mehr.
   Gesundheit und Nebenkosten sind Reiter in Dokumente und öffnen ihren ganzen Bereich. */
var NAV=[
  ["start",     "house", "Start"],
  ["vertraege", "doc",   "Verträge"],
  ["neu",       "plus",  "Neu"],
  ["dokumente", "folder","Dokumente"],
  ["mehr",      "more",  "Mehr"]
];
/* Seitenleiste am Rechner: „Neu“ ganz oben, alle Bereiche; Gesundheit und Nebenkosten eingerückt unter Dokumente,
   Häuser, Zentrale und Mehr unten. [Seite, Symbol, Text, eingerückt, unten] */
function seitenLeiste(){
  return [
    ["start","house","Start"],
    ["vertraege","doc","Verträge"],
    ["dokumente","folder","Dokumente"],
    ["gesundheit","health","Gesundheit",1],
    ["nebenkosten","euro","Nebenkosten",1],
    ["haushalte","users","Häuser & Mitglieder",0,1],
    IST_SUPERADMIN?["zentrale","gauge","Zentrale"]:null,
    ["mehr","more","Mehr"]
  ].filter(Boolean);
}
/* cur = Eintrag der Leiste unten, seite = Eintrag der Seitenleiste (feiner, z. B. Gesundheit unter Dokumente) */
function shell(content,cur,noNav,seite){
  seite=seite||cur;
  var side='<nav class="side" aria-label="'+t("Hauptnavigation")+'"><div class="brand"><img class="logo" src="icon.svg?v=3" alt="">All-Home</div>'+
    '<a class="sb sb-add" href="#/neu" data-a="neu-blatt" aria-haspopup="dialog"'+(seite==="neu"?' aria-current="page"':"")+'>'+ic("plus")+' '+t("Neu hinzufügen")+'</a>'+
    seitenLeiste().map(function(n){
      return '<a class="sb'+(n[3]?" sub":"")+(n[4]?" sbab":"")+'" href="#/'+n[0]+'"'+(seite===n[0]?' aria-current="page"':"")+'>'+ic(n[1])+'<span>'+t(n[2])+'</span></a>';
    }).join("")+
  '</nav>';
  var bottom='<nav class="bnav" aria-label="'+t("Hauptnavigation")+'">'+NAV.map(function(n){
    var on=cur===n[0]?' aria-current="page"':"";
    if(n[0]==="neu")return '<a class="nb nb-add" href="#/neu" data-a="neu-blatt" aria-haspopup="dialog"'+on+'><span class="fab">'+ic("plus",26)+'</span><span class="lbl">'+t("Neu")+'</span></a>';
    return '<a class="nb" href="#/'+n[0]+'"'+on+'><span class="nbi">'+ic(n[1],22)+'</span>'+t(n[2])+'</a>';
  }).join("")+'</nav>';
  return '<div class="shell">'+side+'<main class="main'+(noNav?" ohneleiste":"")+'" id="main">'+content+'</main></div>'+(noNav?"":bottom);
}
/* Kopfzeile: Begrüßung, Haushalt (umschaltbar), Suche */
/* Kopfzeile (1.25.0): kleiner Haus-Umschalter links, Suche rechts – der Seitentitel ist die einzige große Überschrift.
   Hell/Dunkel gibt es nur noch unter Mehr › Darstellung. */
function topBar(){
  var name=HH?(HH.name||t("Haushalt")):t("Haushalt");
  return '<div class="appkopf">'+
    '<button class="hsw" data-a="hh-switch" aria-label="'+esc(t("Haus wählen"))+'">'+ic("house",18)+'<span class="hswn">'+esc(name)+'</span>'+ic("down",16)+'</button>'+
    '<button class="ibtn" data-a="suche" title="'+t("Suchen")+'" aria-label="'+t("Suchen")+'">'+ic("search")+'</button>'+
  '</div>';
}
/* Seitentitel ist die Hauptüberschrift (h1, 1.34.0) – Aussehen über .pt wie bisher */
function seitenTitel(s){return '<h1 class="pt">'+esc(s)+'</h1>';}
function zurueck(hash,label){return '<a class="back" href="'+esc(hash)+'">'+ic("arrow")+' '+esc(label)+'</a>';}

/* ================= Modal / Blatt ================= */
/* Im AllTrack-Stil erscheinen Blatt und Abdeckung erst mit der Klasse .on –
   ohne sie bleibt das Blatt unter dem Rand und die unsichtbare Abdeckung
   schluckt den nächsten Tipp (Fehler bis 10.10.2026). */
/* Tastatur (1.34.0, wie die Rückfrage): Auslöser merken, Blatt fokussieren, Tab bleibt im Blatt, Esc schließt,
   danach Fokus zurück zum Auslöser. Die Seite dahinter ist so lange inert (weder Tab noch Vorleser kommen hin).
   Fokus aufs Blatt, nicht aufs erste Feld – sonst klappt auf dem Handy bei jedem Öffnen die Tastatur auf. */
var MODAL_VORHER=null;   /* {el, sel} – Auslöser des offenen Blatts; sel findet ihn nach render() wieder */
var LAEDT_KARTE='<section class="card"><div class="abrbusy"><span class="spin"></span></div></section>';
/* Letzte Zeile eines Blatts: ein Knopf zum Schließen */
function blattZu(txt){return '<div class="factions"><button class="btn ghost full" type="button" data-a="modal-close">'+(txt||t("Schließen"))+'</button></div>';}
function openModal(html){
  var w=$("#modal");if(!w)return;
  var box=$("#modalBox"),scrim=w.querySelector(".scrim");
  if(w.hidden)MODAL_VORHER=fokusMerken(document.activeElement);
  box.innerHTML='<div class="grab"></div>'+html;
  box.scrollTop=0;
  box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");box.tabIndex=-1;
  var kopf=box.querySelector("h2.mhead");
  if(kopf){kopf.id="modalT";box.setAttribute("aria-labelledby","modalT");}else box.removeAttribute("aria-labelledby");
  box.classList.remove("on");if(scrim)scrim.classList.remove("on");
  w.hidden=false;
  document.body.classList.add("modal-open");
  var r=$("#root");if(r)r.inert=true;
  void box.offsetWidth;   /* Ausgangslage festschreiben, damit der Übergang läuft – ohne requestAnimationFrame */
  box.classList.add("on");if(scrim)scrim.classList.add("on");
  if(!RUECKFRAGE)try{box.focus({preventScroll:true});}catch(e){}
}
function closeModal(still){
  var w=$("#modal");if(!w||w.hidden)return;
  var scrim=w.querySelector(".scrim");if(scrim)scrim.classList.remove("on");
  $("#modalBox").classList.remove("on");
  w.hidden=true;$("#modalBox").innerHTML="";
  document.body.classList.remove("modal-open");
  var r=$("#root");if(r)r.inert=false;
  var f=MODAL_VORHER;MODAL_VORHER=null;
  if(!still)render();
  fokusZurueck(f);
}
function fokusMerken(el){
  if(!el||el===document.body||!el.getAttribute||!document.body.contains(el))return null;
  var sel=null,a=el.getAttribute("data-a"),id=el.getAttribute("data-id"),href=el.getAttribute("href");
  try{
    if(el.id)sel="#"+CSS.escape(el.id);
    else if(a)sel='[data-a="'+CSS.escape(a)+'"]'+(id?'[data-id="'+CSS.escape(id)+'"]':"");
    else if(href)sel='a[href="'+CSS.escape(href)+'"]';
  }catch(e){}
  return {el:el,sel:sel};
}
function fokusZurueck(f){
  if(!f)return;
  try{
    var el=document.body.contains(f.el)?f.el:null;
    /* Nach render() neu gesucht – den sichtbaren Treffer (Seitenleiste und untere Leiste haben dieselben Knöpfe) */
    if(!el&&f.sel)el=[].slice.call(document.querySelectorAll("#root "+f.sel)).find(function(x){return x.getClientRects().length>0;})||null;
    if(el&&el.focus&&!el.closest("[inert],[hidden]"))el.focus({preventScroll:true});
  }catch(e){}
}
/* Was im Blatt per Tab erreichbar ist (sichtbar, nicht gesperrt; von Optionsfeldern nur das gewählte) */
function fokussierbar(box){
  var alle=Array.prototype.filter.call(box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]'),function(el){
    return !el.disabled&&el.type!=="hidden"&&el.tabIndex>=0&&!el.closest("[hidden],[inert]")&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=="hidden";
  });
  return alle.filter(function(el){
    if(el.type!=="radio"||!el.name)return true;
    var gruppe=alle.filter(function(x){return x.type==="radio"&&x.name===el.name;}),an=gruppe.find(function(x){return x.checked;});
    return an?el===an:el===gruppe[0];
  });
}
document.addEventListener("keydown",function(ev){
  if(ev.defaultPrevented||RUECKFRAGE)return;          /* Die Rückfrage liegt obenauf und regelt das selbst */
  var w=$("#modal");if(!w||w.hidden||$("#scan")||$("#appAnsicht"))return;
  var box=$("#modalBox");
  if(ev.key==="Escape"){ev.preventDefault();closeModal();return;}
  if(ev.key!=="Tab"||ev.altKey||ev.ctrlKey||ev.metaKey)return;
  var akt=document.activeElement;
  if(akt&&/^(date|time|datetime-local|month|week)$/.test(akt.type||"")&&box.contains(akt))return;   /* Tab springt dort durch Tag/Monat/Jahr */
  var f=fokussierbar(box);
  if(!f.length){ev.preventDefault();box.focus();return;}
  var i=f.indexOf(akt),drin=box.contains(akt);
  if(ev.shiftKey){if(i===0||!drin||akt===box){ev.preventDefault();f[f.length-1].focus();}}
  else if(i===f.length-1||!drin){ev.preventDefault();f[0].focus();}
});

/* ================= Rückfrage (1.27.0) =================
   Eigenes Blatt statt Browser-Fenster: klar benannte Aktion, „Abbrechen“ hat den Fokus.
   Liegt über einem offenen Blatt, das darunter stehen bleibt. Gibt ein Promise mit true/false zurück.
   o = {titel, text, liste:[…], ja, nein, gefahr} */
var RUECKFRAGE=null;   /* {ok, vorher} – offene Rückfrage */
function rueckfrage(o){
  o=o||{};
  if(RUECKFRAGE)rueckfrageZu(false);
  var w=$("#rueckfrage");
  if(!w){w=document.createElement("div");w.id="rueckfrage";w.hidden=true;document.body.appendChild(w);}
  var mitText=!!(o.text||(o.liste&&o.liste.length));
  return new Promise(function(ok){
    RUECKFRAGE={ok:ok,vorher:document.activeElement};
    w.innerHTML='<div class="scrim" data-a="rf-nein"></div>'+
      '<div class="sheet rfbox" role="alertdialog" aria-modal="true" aria-labelledby="rfT"'+(mitText?' aria-describedby="rfX"':"")+'>'+
        '<div class="grab"></div>'+
        '<h2 class="mhead" id="rfT">'+esc(o.titel||"")+'</h2>'+
        (mitText?'<div class="rftext" id="rfX">'+(o.text?'<p>'+esc(o.text)+'</p>':"")+
          (o.liste&&o.liste.length?'<ul>'+o.liste.map(function(z){return '<li>'+esc(z)+'</li>';}).join("")+'</ul>':"")+'</div>':"")+
        '<div class="factions rfkn">'+
          '<button class="btn full'+(o.gefahr?" rot":"")+'" type="button" data-a="rf-ja">'+esc(o.ja||t("Weiter"))+'</button>'+
          '<button class="btn ghost full" type="button" data-a="rf-nein">'+esc(o.nein||t("Abbrechen"))+'</button>'+
        '</div>'+
      '</div>';
    w.hidden=false;document.body.classList.add("rf-open");
    var box=w.querySelector(".rfbox"),scrim=w.querySelector(".scrim");
    void box.offsetWidth;   /* Ausgangslage festschreiben, damit der Übergang läuft */
    box.classList.add("on");scrim.classList.add("on");
    var nein=w.querySelector('.rfkn [data-a="rf-nein"]');if(nein)nein.focus({preventScroll:true});
  });
}
function rueckfrageZu(ja){
  var f=RUECKFRAGE;if(!f)return;
  RUECKFRAGE=null;
  var w=$("#rueckfrage");if(w){w.hidden=true;w.innerHTML="";}
  document.body.classList.remove("rf-open");
  try{if(f.vorher&&f.vorher.focus&&document.body.contains(f.vorher))f.vorher.focus({preventScroll:true});}catch(e){}
  f.ok(!!ja);
}
/* Tastatur: Esc bricht ab, Tab bleibt in der Rückfrage */
document.addEventListener("keydown",function(ev){
  if(!RUECKFRAGE)return;
  if(ev.key==="Escape"){ev.preventDefault();rueckfrageZu(false);return;}
  if(ev.key==="Tab"){
    var kn=Array.prototype.slice.call(document.querySelectorAll("#rueckfrage .rfkn .btn"));if(!kn.length)return;
    var i=kn.indexOf(document.activeElement);ev.preventDefault();
    kn[(i+(ev.shiftKey?-1:1)+kn.length)%kn.length].focus();
  }
});

/* ================= Zeichnen ================= */
/* ================= Haus-Design (1.39.0) =================
   Oberfläche in haus.js und haus.css, verwandt mit AllTrack 8.0.0. Seit 1.40.0 ab Werk an; wer das bisherige Design will, schaltet
   sie unter Mehr › Darstellung ab (user_settings.smart.haus===false). Gerechnet und gespeichert wird nur hier; das Haus zeichnet.
   Lädt oder zeichnet es nicht, geht es ohne Zutun im bisherigen Design weiter (für diese Version auf diesem Gerät gemerkt). */
var DH=null,DH_LAEDT=false,DH_AUS=false,DH_UHR=null;
function dhMerk(k,v){try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);}catch(e){}return null;}
function dhAn(){return !(PREFS&&PREFS.smart&&PREFS.smart.haus===false);}
function dhKaputt(){return DH_AUS||dhMerk("ah_haus_fehler")===APP_VERSION;}
/* Solange die Einstellungen noch laden (oder offline fehlen), gilt der letzte Stand auf diesem Gerät */
function dhGewuenscht(){
  if(dhKaputt())return false;
  if(booting||!PREFS_DA)return dhMerk("ah_haus")!=="0";
  dhMerk("ah_haus",dhAn()?null:"0");return dhAn();
}
function dhAktiv(){return !!(DH&&DH.HX.an);}
function dhWeg(){if(!dhAktiv())return;try{DH.weg();}catch(e){}applyTheme(themeWahl()==="auto"?systemDunkel():themeWahl()==="dark",true);}
function dhLaden(){
  if(DH||DH_LAEDT)return;DH_LAEDT=true;
  var offen=2,l=document.createElement("link"),s=document.createElement("script");
  function da(){
    if(--offen||!DH_LAEDT)return;clearTimeout(DH_UHR);DH_LAEDT=false;
    try{DH=window.AllHomeHaus(dhBruecke());}catch(e){dhFehler(e);}
    NEU_ZEICHNEN=true;render();
  }
  function nicht(){
    if(!DH_LAEDT)return;clearTimeout(DH_UHR);DH_LAEDT=false;DH_AUS=true;l.remove();s.remove();
    if(me)toast(t("Das Haus-Design ließ sich nicht laden – hier ist das bisherige."),true);
    NEU_ZEICHNEN=true;render();
  }
  l.rel="stylesheet";l.href="haus.css?v="+APP_VERSION;s.src="haus.js?v="+APP_VERSION;
  l.onload=s.onload=da;l.onerror=s.onerror=nicht;DH_UHR=setTimeout(nicht,7000);
  document.head.appendChild(l);document.head.appendChild(s);
}
function dhFehler(e){
  try{console.error(e);}catch(_){}
  fehlerMelden("Haus-Design",e);DH_AUS=true;dhMerk("ah_haus_fehler",APP_VERSION);
  dhWeg();NEU_ZEICHNEN=true;
  toast(t("Im Haus-Design ist etwas schiefgelaufen – hier ist das bisherige."),true);
}
/* Anmeldung, Warteseite, Pflicht-Update: immer im bisherigen Kleid */
function tor(html){dhWeg();$("#root").innerHTML=html;}
/* Rahmen um den Seiteninhalt: das Haus, wenn eingeschaltet, sonst der bisherige. false = es steht schon etwas anderes da
   (Haus lädt noch, oder nach einem Fehler wurde neu gezeichnet). */
function rahmen(inhalt,cur,ohne,seite,o){
  if(dhGewuenscht()){
    if(!DH){dhLaden();if(DH_LAEDT){$("#root").innerHTML=ladeHtml();return false;}}
    else{
      var rt=route();
      try{DH.zeichne(Object.assign({name:rt.name,params:rt.params,inhalt:inhalt,cur:cur,ohne:ohne},o||{}));return true;}
      catch(e){dhFehler(e);render();return false;}
    }
  }
  dhWeg();$("#root").innerHTML=shell(inhalt,cur,ohne,seite);
  return true;
}
/* Während Daten laden: das Haus steht mit dunklen Fenstern da. art 1 = App-Start, 2 = Hauswechsel */
function dhPause(art){
  if(!me||!dhGewuenscht())return false;
  if(!DH){dhLaden();return false;}
  try{DH.zeichne({name:"start",params:{},inhalt:"",cur:"start",laedt:art});return true;}catch(e){dhFehler(e);return false;}
}
/* Nach dem Ablegen zeigt das Haus, in welchem Zimmer das Dokument liegt; sonst geht es wie bisher weiter */
function ablageZiel(d,sonst){
  d=d&&(dokById(d.id)||d);
  if(!dhAktiv()||!d||!DH.zimmer(d))return sonst;
  DH.HX.wurf=d.id;return "#/start?d="+d.id;
}
/* Schalter unter Mehr › Darstellung */
function dhSchalterHtml(){
  var an=dhAn();
  return '<div class="dhaus">'+(an?"":'<img class="dbild" src="haus-vorschau.svg" alt="" width="400" height="366">')+'<div class="pickliste">'+
    appWahl("dh-an",an,t("Haus-Design"),t("Das ganze Haus als Startseite"),false)+
    (an?appWahl("dh-extras",dhMerk("ah_haus_extras")!=="0",t("Kleine Überraschungen"),t("Katze, Lichterkette, Feuerwerk"),false):"")+'</div>'+
    (an&&dhKaputt()?'<button class="btn full" type="button" data-a="dh-neu" style="margin-top:10px">'+t("Noch einmal versuchen")+'</button>':"")+'</div>';
}
function dhSchalten(an){
  dhMerk("ah_haus_fehler",null);DH_AUS=false;closeModal(true);NEU_ZEICHNEN=true;
  smartSchalten("haus",an);
  if(an&&route().name!=="start")go("#/start");
}
/* Alles, was haus.js aus dieser Datei braucht */
function dhBruecke(){
  return {ic:ic,sym:sym,esc:esc,t:t,tf:tf,tn:tn,eur:eur,eur0:eur0,ARTEN:ARTEN,ALLTRACK_URL:ALLTRACK_URL,
    get CONTRACTS(){return CONTRACTS;},get HOUSEHOLDS(){return HOUSEHOLDS;},get HH(){return HH;},get LEER_AUF(){return LEER_AUF;},
    sprache:function(){return curLang;},todayISO:todayISO,plusTage:plusTage,fmtDate:fmtDate,tageTxt:tageTxt,
    route:route,go:go,render:render,openModal:openModal,closeModal:closeModal,blattZu:blattZu,
    applyTheme:applyTheme,themeWahl:themeWahl,isDark:isDark,systemLeisten:systemLeisten,haushaltSetzen:haushaltSetzen,
    gesperrt:function(){var m=$("#modal");return !!(RUECKFRAGE||APP_ANSICHT||SCAN||(m&&!m.hidden));},
    artInfo:artInfo,aktiveArten:aktiveArten,artMonatskosten:artMonatskosten,spiegelArt:spiegelArt,vertraegeDerArt:vertraegeDerArt,weitereVertraege:weitereVertraege,
    monatskosten:monatskosten,nkVorauszahlungMonat:nkVorauszahlungMonat,slotKosten:slotKosten,imArchiv:imArchiv,vertragById:vertragById,personName:personName,
    fristInfo:fristInfo,terminInfo:terminInfo,naheTermine:naheTermine,terminZeile:terminZeile,fahrzeugVon:fahrzeugVon,kzHtml:kzHtml,anbieterKachel:anbieterKachel,
    energieInfo:energieInfo,energieKuenftig:energieKuenftig,energieFehlt:energieFehlt,alltrackAn:alltrackAn,
    aufgabenOffen:aufgabenOffen,aufgStufe:aufgStufe,aufgZeile:aufgZeile,escPunkt:escPunkt,
    dokById:dokById,istMed:istMed,docTitel:docTitel,alleDokumente:alleDokumente,blickZeile:blickZeile,dokKurzInhalt:dokKurzInhalt,
    medZeile:medZeile,medDatum:medDatum,medSumme:medSumme,medNeuesteZuerst:medNeuesteZuerst,medArztGruppen:medArztGruppen,fachInfo:fachInfo,
    medSuche:function(q){medFilter.q=q;medFilter.ansicht="zeit";medFilter.fach=medFilter.person=medFilter.jahr="";go("#/gesundheit");},
    nkSortiert:nkSortiert,nkErgebnis:nkErgebnis,nkLabel:nkLabel,nkSumme:nkSumme,nkOhneWerte:nkOhneWerte,istNkDok:istNkDok,
    topBar:topBar,appUpdateKarte:appUpdateKarte,teilFehltHtml:teilFehltHtml,adminZeile:adminZeile,lueckenKarte:lueckenKarte,zuletztBlock:zuletztBlock};
}

function render(){
  var erzwingen=NEU_ZEICHNEN;NEU_ZEICHNEN=false;
  energieHeute();FRISCH.offen=false;
  var r=$("#root");if(!r)return;
  /* Freigabe-Link aus der Mail: geht auch ohne Anmeldung */
  if(route().name==="freigabe"){tor(freigabeSeiteHtml());return;}
  if(appUpdatePflicht()){tor(appPflichtHtml());return;}
  /* Neues Passwort vergeben: die Sitzung aus Link/Code öffnet die App erst danach */
  if(AUTH_MODE==="reset"){tor(authHtml());return;}
  if(booting){if(!dhPause(1))tor(ladeHtml());return;}
  if(!me){tor(authHtml());return;}
  /* Konto noch nicht freigegeben: nur die Warteseite */
  if(freigabeFehlt()){tor(wartenHtml());return;}
  var rt=route();
  /* Scanner: eigene Ebene über der App; die Adresse hält ihn offen */
  if(rt.name!=="scan"&&SCAN&&!SCAN_SPEICHERN)scannerAus();   /* beim Speichern bleibt er offen, bis alles oben ist */
  /* Daten kamen nicht an? Das muss man sehen, nicht erraten. */
  if(LADEFEHLER){rahmen(ladefehlerHtml(),"start",false,"",{fehler:true});return;}
  if(rt.name==="scan"){if(rahmen("","neu"))scannerZeigen(rt.params);return;}
  /* Noch nicht eingerichtet? Dann führt alles zuerst in die Arten-Auswahl. */
  if(SETUP&&!SETUP.eingerichtet&&["einrichten","mehr","haushalte","haushalt","logos","dokumente","ablage","kikosten","nebenkosten","registrierungen","umzug","zentrale","nkanalyse","formular","suche","geraete","papierkorb"].indexOf(rt.name)<0){
    rahmen(viewEinrichten(true),"start");
    return;
  }
  /* Seiten mit Eingaben (1.31.0): ein render() aus dem Hintergrund zeichnet sie nicht neu – Eingaben, Fokus und Cursor bleiben.
     Neu gezeichnet wird bei einem Seitenwechsel oder in einer anderen Sprache (der Entwurf wandert dann mit). */
  var vf=$("#vForm"),sq=$("#sq");
  if(rt.name==="formular"&&FORM&&!FORM.neu&&vf){
    if(!erzwingen&&vf.getAttribute("data-lang")===curLang)return;
    try{FORM.entwurf=formularEntwurf();}catch(e){}
  }
  if(!erzwingen&&rt.name==="suche"&&sq&&sq.getAttribute("data-lang")===curLang){sucheLaufen();return;}
  if(rt.name!=="dokumente"&&rt.name!=="ablage")DOK_Q="";   /* Suche gilt nur, solange man dort bleibt */
  /* cur = Leiste unten, seite = Seitenleiste am Rechner (leer = wie cur) */
  var inhalt="",cur=rt.name,seite="",von=rt.params.von,ohne=false,heil=true;
  try{
  if(rt.name==="start")           inhalt=viewStart();
  else if(rt.name==="vertraege")  inhalt=viewVertraege();
  else if(rt.name==="neu")        inhalt=viewNeu();
  else if(rt.name==="gesundheit"){inhalt=viewGesundheit();cur="dokumente";seite="gesundheit";}
  else if(rt.name==="mehr")       inhalt=viewMehr();
  else if(rt.name==="einrichten"){inhalt=viewEinrichten(false);cur="mehr";}
  else if(rt.name==="art")       {inhalt=viewArt(rt.params.k);cur="vertraege";}
  else if(rt.name==="vertrag")   {inhalt=viewVertrag(rt.params.id);cur="vertraege";}
  else if(rt.name==="archiv")    {inhalt=viewArchiv();cur="vertraege";}
  else if(rt.name==="termine"||rt.name==="fristen"){inhalt=viewTermine();cur="start";}
  else if(rt.name==="kosten")    {inhalt=viewKosten();cur="start";}
  else if(rt.name==="vorschlaege"||rt.name==="erledigen"){inhalt=viewErledigen();cur="start";}
  else if(rt.name==="haushalte") {inhalt=viewHaushalte();cur="mehr";seite="haushalte";}
  else if(rt.name==="haushalt")  {inhalt=viewHaushalt(rt.params.id);cur="mehr";seite="haushalte";}
  else if(rt.name==="logos")     {inhalt=viewLogos();cur="mehr";}
  else if(rt.name==="kikosten")  {inhalt=viewKiKosten();cur="mehr";}
  else if(rt.name==="geraete")   {inhalt=viewGeraete();cur="mehr";}
  else if(rt.name==="papierkorb"){inhalt=viewPapierkorb();cur="mehr";}
  else if(rt.name==="registrierungen"){ZT_ANSICHT.tab="konten";inhalt=viewZentrale();cur="mehr";seite="zentrale";}
  else if(rt.name==="zentrale")  {inhalt=viewZentrale();cur="mehr";seite="zentrale";}
  else if(rt.name==="nkanalyse") {inhalt=viewNkAnalyse();cur="dokumente";seite="nebenkosten";}
  else if(rt.name==="nebenkosten"){inhalt=viewNebenkosten();cur=von==="vertrag"?"vertraege":"dokumente";seite="nebenkosten";}
  else if(rt.name==="umzug")     {inhalt=viewUmzug();cur=von==="vertrag"?"vertraege":(von==="dokumente"?"dokumente":"mehr");seite=cur==="mehr"?"haushalte":cur;}
  else if(rt.name==="dokumente"||rt.name==="ablage"){inhalt=viewDokumente();cur="dokumente";}
  else if(rt.name==="formular")  {inhalt=viewFormular(rt.params);cur="vertraege";ohne=true;}
  else if(rt.name==="suche")     {inhalt=viewSuche(rt.params.q);cur="";ohne=true;}
  else                            inhalt=viewStart();
  }catch(e){
    ohne=false;heil=false;
    /* Eine Ansicht scheitert an unerwarteten Daten: sichtbar melden, Navigation bleibt */
    try{console.error(e);}catch(_){}
    fehlerMelden("Ansicht",e);
    inhalt=zurueck("#/start",t("Start"))+fehlerKarte(t("Diese Ansicht ließ sich nicht aufbauen. Deine Daten sind nicht betroffen."),true)+
      '<button class="btn" type="button" data-a="neu-laden">'+t("Neu laden")+'</button>';
  }
  if(!rahmen(inhalt,cur,ohne,seite,{eigen:heil}))return;
  if(rt.name==="formular"&&FORM)formularBereit();
  if(rt.name==="suche")sucheBereit();
  if(rt.name==="nebenkosten"&&typeof nkmNachZeichnen==="function"){try{nkmNachZeichnen();}catch(e){try{console.error(e);}catch(_){}}}
  reiterImBlick();
}
/* Wischbare Reiterleisten (1.24.0): der gewählte Reiter steht nach dem Zeichnen im Blick */
function reiterImBlick(){
  document.querySelectorAll("#root .langrow.zttabs,#root .langrow.medtabs,#root .langrow.doktabs").forEach(function(leiste){
    var on=leiste.querySelector(".lb.on");if(!on||leiste.scrollWidth<=leiste.clientWidth+1)return;
    var a=on.getBoundingClientRect(),b=leiste.getBoundingClientRect();
    if(a.left<b.left||a.right>b.right)leiste.scrollLeft+=a.left-b.left-(b.width-a.width)/2;
  });
}
/* Fehler, der stehen bleibt – anders als eine Kurzmeldung, die man verpasst.
   Wird einmal je Text gemeldet (fehlerMelden), außer der Aufrufer hat die Ursache schon gemeldet (still). */
function fehlerKarte(txt,still){
  if(!still)fehlerMelden("Fehlerkarte",txt);
  return '<div class="sug bad" style="margin-bottom:14px"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
    '<div class="st">'+t("Das hat nicht geklappt")+'</div>'+
    '<div class="sx">'+esc(txt)+'</div></div></div>';
}
function ladefehlerHtml(){
  fehlerMelden("Laden",LADEFEHLER);
  /* 1.35.0: Ursache in Worten; der Rohtext steht aufklappbar darunter (und geht ins Fehlerprotokoll) */
  var roh=String(LADEFEHLER||""),netz=navigator.onLine===false?t("Keine Internetverbindung."):
    /failed to fetch|network|load failed|err_|timeout|zeitüberschreitung|netzwerk/i.test(roh)?t("Der Server ist gerade nicht erreichbar."):
    t("Der Server hat einen Fehler gemeldet.");
  return seitenTitel(t("Daten nicht erreichbar"))+
    '<div class="sugs"><div class="sug bad"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
      '<div class="st">'+t("All-Home kommt gerade nicht an deine Daten.")+'</div>'+
      '<div class="sx">'+esc(netz)+'</div>'+
      (roh?'<details class="warum"><summary>'+t("Details")+ic("down",14)+'</summary><div class="sx">'+esc(roh)+'</div></details>':"")+
      '<div class="sa"><button class="btn" data-a="neu-laden">'+ic("refresh")+' '+t("Erneut versuchen")+'</button></div>'+
    '</div></div></div>';
}
function ladeHtml(){
  return '<div class="auth"><div class="authc" style="text-align:center">'+
    '<img src="icon.svg?v=3" alt="" style="width:64px;height:64px;border-radius:var(--r-lg);margin:0 auto 14px;display:block">'+
    '<div class="spin" style="margin:0 auto"></div>'+
    '<p class="mut" style="margin-top:14px">'+t("All-Home wird geladen …")+'</p>'+
  '</div></div>';
}

/* ================= Datenzugriff ================= */
function hhKey(){return "ah_hh_"+(me?me.id:"anon");}

async function ladeHaushalte(){
  var r=await sbPub.from("households").select("id,name,adresse,created_at").order("created_at",{ascending:true});
  /* Bei einem Fehler abbrechen – sonst sähe es aus wie „kein Haushalt" und es würde ein neuer angelegt. */
  if(!r||r.error)throw (r&&r.error)||new Error(t("Haushalte nicht erreichbar"));
  HOUSEHOLDS=r.data||[];
  var gemerkt=null;try{gemerkt=localStorage.getItem(hhKey());}catch(e){}
  var id=(gemerkt&&HOUSEHOLDS.some(function(h){return h.id===gemerkt;}))?gemerkt:(HOUSEHOLDS.length?HOUSEHOLDS[0].id:null);
  if(!id){
    /* Noch kein Haushalt: einen anlegen (RPC liegt im public-Schema) */
    try{
      var c=await sbPub.rpc("create_household",{p_name:t("Mein Haushalt")});
      if(c&&!c.error&&c.data){
        id=c.data;
        var r2=await sbPub.from("households").select("id,name,adresse,created_at").order("created_at",{ascending:true});
        HOUSEHOLDS=(r2&&r2.data)||[];
      }
    }catch(e){}
  }
  HH=hausById(id);
  try{if(id)localStorage.setItem(hhKey(),id);}catch(e){}
}

/* Welche Arten hat dieser Haushalt angehakt? */
async function ladeSetup(){
  SETUP={household_id:HH?HH.id:null,arten:[],eingerichtet:false};
  if(!HH)return;
  var r=await sb.from("household_setup").select("*").eq("household_id",HH.id).maybeSingle();
  /* Fehler NICHT verschlucken: sonst sieht man nur eine leere Einrichtung und
     merkt nicht, dass die Verbindung klemmt. */
  if(r&&r.error)throw r.error;
  if(r&&r.data)SETUP=r.data;
}
async function speichereSetup(arten,fertig){
  if(!HH)return;
  var reihe={household_id:HH.id,arten:arten,eingerichtet:!!fertig,updated_at:new Date().toISOString()};
  var r=await sb.from("household_setup").upsert(reihe).select("*").single();
  if(r&&r.error)throw r.error;
  SETUP=(r&&r.data)||reihe;
}

/* Verträge, Dokumente, Personen des Haushalts. Dokumente ohne den Volltext –
   der kann je Scan einige Zehntausend Zeichen lang sein und wird nur gesucht. */
var DOK_SPALTEN="id,household_id,user_id,contract_id,doc_type,filename,storage_path,mime_type,size_bytes,doc_date,extracted,"+
  "zusammenfassung,note,created_at,person_id,bereich,arzt,fachrichtung,med_typ,betrag,behandlungsdatum,content_hash,ki_pending,"+
  "titel,ai_lang,i18n,weitere_seiten,seiten,ohne_ki,nk_id";
/* Alle Zeilen holen: je Seite 1000 (Grenze von PostgREST), bis eine Seite kürzer ist.
   Zweite Sortierung nach id, damit sich Seiten bei gleichem Zeitstempel nicht überschneiden. */
async function alleSeiten(abfrage){
  var alle=[],N=1000;
  for(var s=0;s<100;s++){
    var r=await abfrage().order("id",{ascending:true}).range(s*N,s*N+N-1);
    if(r.error)return r;
    var d=r.data||[];alle=alle.concat(d);
    if(d.length<N)break;
  }
  return {data:alle,error:null};
}
/* ---- Teilausfälle (1.36.0) ----
   Verträge und Dokumente sind Pflicht (sonst Störungsseite). Personen, Nebenkosten, Erledigtes und AllTrack können einzeln
   ausfallen: zweiter Versuch nach kurzer Pause; dann bleibt der letzte Stand dieses Hauses aus dieser Sitzung stehen.
   Gibt es keinen, steht der Teil in TEIL_FEHLT und die Ansichten sagen „Nicht geladen“ statt „Noch nichts da“.
   TEIL_HAUS: Haus, zu dem die Daten gerade gehören. TEIL_OFFEN: Ausfälle, die noch ins Fehlerprotokoll müssen. */
var TEIL_NAME={personen:"Personen",nk:"Nebenkosten",erledigt:"Erledigtes",energie:"Strom, Gas, Wasser"};
var TEIL_HAUS={},TEIL_FEHLT={},TEIL_OFFEN={};
async function mitWiederholung(abfrage){
  for(var i=0;;i++){
    var r;try{r=await abfrage();}catch(e){r={data:null,error:e};}
    if(!r)r={data:null,error:new Error("leere Antwort")};
    if(!r.error||i>=1)return r;
    await new Promise(function(weiter){setTimeout(weiter,700);});
  }
}
/* Antwort eines Teils übernehmen; true = angekommen, false = alter Stand gilt weiter oder der Teil fehlt */
function teilDa(name,h,fehler){
  if(!fehler){TEIL_HAUS[name]=h;delete TEIL_FEHLT[name];return true;}
  var m=String(fehlerText(fehler)||"");
  TEIL_OFFEN[name]=/failed to fetch|network|load failed|timeout|abort/i.test(m)||navigator.onLine===false?"Verbindung":m.slice(0,200);
  if(TEIL_HAUS[name]!==h){delete TEIL_HAUS[name];TEIL_FEHLT[name]=1;}
  return false;
}
/* Ausfälle melden, sobald wieder etwas vom Server ankam – vorher käme auch die Meldung nicht durch */
function teileMelden(){
  Object.keys(TEIL_OFFEN).forEach(function(k){var g=TEIL_OFFEN[k];delete TEIL_OFFEN[k];
    fehlerMelden("Laden",{message:"Teil nicht geladen: "+TEIL_NAME[k]+" ("+g+")"});});
}
function teileFehlen(){
  return Object.keys(TEIL_NAME).filter(function(k){return !!TEIL_FEHLT[k]&&(k!=="energie"||energieErwartet());});
}
/* AllTrack fehlt nur, wer es nutzt: Verbindung nicht aus und Strom, Gas oder Wasser angehakt */
function energieErwartet(){
  return alltrackModus()!=="aus"&&Object.keys(ARTEN).some(function(k){return !!ARTEN[k].spiegel&&artAktiv(k);});
}
function energieFehlt(){return teileFehlen().indexOf("energie")>=0;}
function teilFehltHtml(nur){
  var l=teileFehlen().filter(function(k){return !nur||k===nur;});if(!l.length)return "";
  return '<div class="sug warn" style="margin-bottom:14px"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
    '<div class="st">'+esc(tf("Nicht geladen: {0}",l.map(function(k){return t(TEIL_NAME[k]);}).join(", ")))+'</div>'+
    '<div class="sa"><button class="btn sm" type="button" data-a="teile-neu">'+ic("refresh",16)+' '+t("Erneut versuchen")+'</button></div></div></div>';
}
async function teileNeuLaden(still){
  try{await Promise.all([ladeDaten(),ladeEnergie()]);}
  catch(e){if(!still)toast(t("Daten nicht erreichbar")+": "+errMsg(e),true);return;}
  if(teileFehlen().length){if(!still)toast(t("Der Server ist gerade nicht erreichbar."),true);return;}
  if(!still)closeModal(true);
  if(!still||["formular","suche"].indexOf(route().name)<0&&!document.body.classList.contains("modal-open"))render();
  erinnerungenPlanen();
}
window.addEventListener("online",function(){if(me&&HH&&!LADEFEHLER&&teileFehlen().length)teileNeuLaden(true);else if(FRISCH.faellig)auffrischen();});
/* ================= Auffrischen (1.40.1) =================
   Bis 1.40.0 blieb eine offene App auf dem Stand, mit dem sie geladen wurde: Nach Mitternacht galten weiter Preis, Abschlag und
   „heute“ von gestern, und was andere eintrugen, fehlte bis zum nächsten Start.
   Neuer Tag: Die Seite wird gleich neu gezeichnet, auch ohne Netz (energieHeute). Danach und nach mehr als einer Minute im
   Hintergrund lädt die App still nach und zeichnet nur, wenn sich etwas geändert hat.
   Offene Blätter, Eingaben, Scanner und laufende Arbeit gehen vor; nachgeholt wird im Minutentakt. */
var FRISCH={tag:todayISO(),weg:0,laeuft:false,faellig:false,offen:false};   /* faellig: Nachladen steht aus · offen: Zeichnen steht aus */
function frischGesperrt(){
  if(RUECKFRAGE||APP_ANSICHT||SCAN||IMPORT.laeuft||document.body.classList.contains("modal-open")||$('[aria-busy="true"]'))return true;
  var r=$("#root"),a=document.activeElement;
  if(r&&a&&r.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return true;
  return !!r&&[].some.call(r.querySelectorAll("input,textarea"),function(e){
    if(e.type==="hidden"||e.type==="file")return false;
    return e.type==="checkbox"||e.type==="radio"?e.checked!==e.defaultChecked:e.value!==e.defaultValue;
  });
}
function frischBereit(){return !!(me&&HH&&!booting&&!SITZUNG_LAEUFT&&!LADEFEHLER&&!freigabeFehlt());}
function frischZeigen(){if(FRISCH.offen&&frischBereit()&&!frischGesperrt())render();}
function frischStand(){return JSON.stringify([CONTRACTS,DOCS,PERSONS,NK,ERLEDIGT,ENERGIE,AT_DOKS,AT_ABR,TEIL_FEHLT]);}
async function auffrischen(){
  FRISCH.faellig=true;
  if(FRISCH.laeuft||!frischBereit()||navigator.onLine===false||frischGesperrt())return;
  FRISCH.laeuft=true;
  var h=HH.id,vorher=frischStand();
  try{
    /* Nicht erreichbar oder überholt (false): Der bisherige Stand bleibt, die nächste Minute versucht es wieder. Beide Teile abwarten */
    var da=await Promise.all([ladeDaten(true).then(null,function(){return false;}),ladeEnergie()]);
    FRISCH.faellig=da[0]===false;
    if(HH&&HH.id===h&&frischStand()!==vorher){FRISCH.offen=true;frischZeigen();erinnerungenPlanen();}
  }catch(e){fehlerMelden("Auffrischen",e);}
  FRISCH.laeuft=false;
}
/* Takt und Rückkehr: Tag prüfen, Ausstehendes zeigen, bei Bedarf nachladen */
function frischPruefen(nachladen){
  if(FRISCH.tag!==todayISO()){FRISCH.tag=todayISO();FRISCH.offen=true;nachladen=true;}
  frischZeigen();
  if(nachladen||FRISCH.faellig)auffrischen();
}
function frischZurueck(){var weg=FRISCH.weg?Date.now()-FRISCH.weg:0;FRISCH.weg=0;frischPruefen(weg>60000);}
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")frischZurueck();else FRISCH.weg=Date.now();});
setInterval(function(){if(document.visibilityState==="visible"&&me)frischPruefen();},60000);
/* still (1.40.1): Nachladen im Hintergrund. Hat inzwischen jemand hier etwas gespeichert oder erledigt, ist die Antwort überholt: false */
var DATEN_STAND=0;
async function ladeDaten(still){
  if(!HH){CONTRACTS=[];DOCS=[];PERSONS=[];NK=[];ERLEDIGT=[];return;}
  var h=HH.id,stand=still?DATEN_STAND:++DATEN_STAND,erl=ERLEDIGT_STAND;
  var antw=await Promise.all([
    function(){return alleSeiten(function(){return ohnePapierkorb(sb.from("contracts").select("*").eq("household_id",h)).order("created_at",{ascending:false});});},
    function(){return alleSeiten(function(){return ohnePapierkorb(sb.from("documents").select(DOK_SPALTEN).eq("household_id",h)).order("created_at",{ascending:false});});},
    function(){return alleSeiten(function(){return sb.from("persons").select("*").eq("household_id",h).order("created_at",{ascending:true});});},
    function(){return alleSeiten(function(){return sb.from("nk_abrechnungen").select("*").eq("household_id",h).order("von",{ascending:true});});},
    function(){return sb.from("erledigt").select("*").eq("household_id",h).order("erledigt_am",{ascending:false}).limit(1000);}
  ].map(mitWiederholung));
  if(!HH||HH.id!==h)return;   /* Haus inzwischen gewechselt */
  if(still&&(stand!==DATEN_STAND||erl!==ERLEDIGT_STAND))return false;
  if(antw[0].error)throw antw[0].error;
  CONTRACTS=antw[0].data||[];
  if(antw[1].error)throw antw[1].error;
  DOCS=antw[1].data||[];
  if(teilDa("personen",h,antw[2].error))PERSONS=antw[2].data||[];else if(TEIL_FEHLT.personen)PERSONS=[];
  if(teilDa("nk",h,antw[3].error))NK=antw[3].data||[];else if(TEIL_FEHLT.nk)NK=[];
  if(teilDa("erledigt",h,antw[4].error))ERLEDIGT=antw[4].data||[];else if(TEIL_FEHLT.erledigt)ERLEDIGT=[];
  teileMelden();
  /* Verweis auf einen Vertrag im Papierkorb ruht: hier ohne Vertrag, nach dem Zurückholen wieder zugeordnet */
  var da={};CONTRACTS.forEach(function(c){da[c.id]=1;});
  DOCS.concat(NK).forEach(function(x){if(x.contract_id&&!da[x.contract_id])x.contract_id=null;});
  papierkorbAufraeumen();
  /* Die Bestätigungskarte hält eine Kopie des Dokuments – mit auffrischen, sonst zeigt sie den alten Stand */
  if(REVIEW){var frisch=dokById(REVIEW.id);if(frisch)REVIEW=frisch;}
}

/* ================= Papierkorb (1.40.0) =================
   Gelöschte Verträge und Dokumente tragen papierkorb_bis (die Datenbank setzt heute + 30 Tage) und fehlen in allen Abfragen.
   Danach räumt die App beim nächsten Öffnen des Hauses auf: erst die Dateien, dann die Einträge. „Abgelaufen“ entscheidet die
   Uhr der Datenbank ("now"), nicht die des Geräts. */
var PK=null,PK_GERAEUMT={};   /* PK: {hh, liste, fehler, laedt, am} · PK_GERAEUMT: je Haus einmal je Sitzung */
function ohnePapierkorb(q){return q.is("papierkorb_bis",null);}
async function papierkorbSetzen(tabelle,ids,rein,sonst){
  var r=await sb.from(tabelle).update({papierkorb_bis:rein?new Date().toISOString():null}).in("id",ids).select("id");
  geschrieben(r,sonst||t("Es wurde nichts geändert – fehlende Berechtigung?"));
  if(PK)PK.am=0;
  return r.data.length;
}
async function papierkorbZurueck(tabelle,ids){
  try{
    await papierkorbSetzen(tabelle,ids,false);
    await ladeDaten();if(route().name==="papierkorb")await ladePapierkorb();else render();
    toastOk(t("Zurückgeholt"));
  }catch(e){toast(t("Änderung fehlgeschlagen")+": "+errMsg(e),true);}
}
async function papierkorbLesen(hh,abgelaufen){
  function q(tabelle,spalten){
    var a=sb.from(tabelle).select(spalten).eq("household_id",hh);
    return abgelaufen?a.lt("papierkorb_bis","now"):a.not("papierkorb_bis","is",null);
  }
  var r=await Promise.all([q("contracts","id,art,anbieter,papierkorb_bis"),q("documents",DOK_SPALTEN+",papierkorb_bis")]);
  if(r[0].error||r[1].error)throw r[0].error||r[1].error;
  return {vertraege:r[0].data||[],docs:r[1].data||[]};
}
/* Endgültig: Dateien, auf die noch ein anderes Dokument zeigt, bleiben liegen. Gelöscht wird nur, was noch im Papierkorb ist. */
async function papierkorbEndgueltig(hh,vIds,dIds){
  var alle=await papierkorbLesen(hh);
  if(!HH||HH.id!==hh)return;   /* Haus inzwischen gewechselt: DOCS gehört zu einem anderen */
  var docs=alle.docs.filter(function(d){return dIds.indexOf(d.id)>=0;}),r;
  dIds=docs.map(function(d){return d.id;});
  var pfade=pfadeNurHier([].concat.apply([],docs.map(dokPfade)),dIds,alle.docs);
  await dateienLoeschen(sb,BUCKET,pfade);
  if(dIds.length){r=await sb.from("documents").delete().in("id",dIds).not("papierkorb_bis","is",null).select("id");
    geschrieben(r,t("Es wurde nichts gelöscht – fehlende Berechtigung oder das Dokument ist schon weg."));}
  if(vIds.length){r=await sb.from("contracts").delete().in("id",vIds).not("papierkorb_bis","is",null).select("id");
    geschrieben(r,t("Es wurde nichts gelöscht – fehlende Berechtigung oder der Vertrag ist schon weg."));}
}
async function papierkorbAufraeumen(){
  var hh=HH&&HH.id;if(!hh||PK_GERAEUMT[hh])return;PK_GERAEUMT[hh]=1;
  function id(x){return x.id;}
  await nebenbei("Papierkorb",async function(){
    var x=await papierkorbLesen(hh,true);
    if(x.vertraege.length+x.docs.length)await papierkorbEndgueltig(hh,x.vertraege.map(id),x.docs.map(id));
  });
}
async function ladePapierkorb(){
  if(!HH)return;
  var hh=HH.id;if(!PK||PK.hh!==hh)PK={hh:hh,liste:null,fehler:null};
  var p=PK;p.laedt=true;
  try{
    var x=await papierkorbLesen(hh);
    p.liste=x.vertraege.map(function(c){var a=artInfo(c.art||"sonstiges");return {id:"v:"+c.id,name:c.anbieter||a.label,art:a.label,bild:sym(a.icon),bis:c.papierkorb_bis};})
      .concat(x.docs.map(function(d){return {id:"d:"+d.id,name:docTitel(d),art:(istMed(d)?medTypInfo(d.med_typ):dtInfo(d.doc_type)).label,bild:ic("doc",18),bis:d.papierkorb_bis};}))
      .sort(function(a,b){return String(b.bis).localeCompare(String(a.bis));});
    p.fehler=null;
  }catch(e){p.fehler=errMsg(e);}
  p.am=Date.now();p.laedt=false;
  if(PK===p&&route().name==="papierkorb")render();
}
function viewPapierkorb(){
  var kopf=zurueck("#/mehr",t("Mehr"))+seitenTitel(t("Papierkorb"));
  if(!PK||PK.hh!==HH.id||(!PK.laedt&&Date.now()-(PK.am||0)>10000))ladePapierkorb();
  if(PK.fehler)kopf+=fehlerKarte(PK.fehler);
  if(!PK.liste)return kopf+(PK.fehler?"":LAEDT_KARTE);
  if(!PK.liste.length)return kopf+'<section class="card"><div class="empty"><div class="ei">'+ic("trash",28)+'</div><h2>'+t("Der Papierkorb ist leer")+'</h2></div></section>';
  return kopf+'<section class="card"><div class="dlist">'+PK.liste.map(function(x){
      var tage=Math.max(1,Math.ceil((Date.parse(x.bis)-Date.now())/864e5));
      return '<button class="drow3" type="button" data-a="pk-menue" data-id="'+esc(x.id)+'" aria-haspopup="dialog"><span class="di">'+x.bild+'</span>'+
        '<span class="db"><span class="dn">'+esc(x.name)+'</span><span class="dm"><span>'+esc(x.art)+'</span><span>'+tn(tage,"noch {0} Tag","noch {0} Tage")+'</span></span></span>'+
        '<span class="go">'+ic("right",18)+'</span></button>';
    }).join("")+'</div></section>'+
    '<button class="btn ghost full" type="button" data-a="pk-leeren" style="margin-top:12px">'+ic("trash")+' '+t("Papierkorb leeren")+'</button>';
}
function pkEintrag(id){return ((PK&&PK.liste)||[]).find(function(x){return x.id===id;})||null;}
function pkTabelle(id){return id.charAt(0)==="v"?"contracts":"documents";}
function papierkorbMenue(id){
  var x=pkEintrag(id);if(!x)return;
  toastWeg();   /* „Rückgängig“ läge sonst über dem Blatt */
  menueZeigen(x.name,menueOpt("pk-zurueck",id,"rueck",t("Zurückholen")),menueOpt("pk-weg",id,"trash",t("Endgültig löschen"),true));
}
/* id leer = alles */
async function papierkorbLeeren(id){
  var l=id?[pkEintrag(id)].filter(Boolean):((PK&&PK.liste)||[]);if(!l.length||!HH)return;
  var titel=id?tf("„{0}“ endgültig löschen?",l[0].name):t("Papierkorb leeren?");
  if(!await rueckfrage({titel:titel,text:id?"":tn(l.length,"{0} Eintrag wird endgültig gelöscht.","{0} Einträge werden endgültig gelöscht."),ja:t("Endgültig löschen"),gefahr:true}))return;
  closeModal(true);
  function ids(k){return l.filter(function(x){return x.id.charAt(0)===k;}).map(function(x){return x.id.slice(2);});}
  try{await papierkorbEndgueltig(HH.id,ids("v"),ids("d"));toastOk(t("Endgültig gelöscht"));}
  catch(e){toast(t("Löschen fehlgeschlagen")+": "+errMsg(e),true);}
  await ladePapierkorb();
}

/* ---- Energie aus AllTrack spiegeln ----
   AllTrack führt Strom, Gas und Wasser mit Tarifen und Ablesungen im
   public-Schema. All-Home zeigt den aktuellen Tarif nur an und verlinkt dorthin;
   geschrieben wird hier nichts. */
var ALLTRACK_URL="../verbrauchs-tracker/";
/* Spalten von public.tariffs (AllTrack): category, anbieter, abschlag (€/Monat),
   arbeitspreis (€ je Einheit), grundpreis_jahr (€/Jahr), gueltig_ab,
   vertragsstart, laufzeit (Text), kuendigungsfrist (Text), kundennummer. */
/* Rohdaten eines Hauses aus AllTrack; fehler nur, wenn Tarife oder Abschläge fehlen (dann stimmten die Beträge nicht) */
async function atAbfragen(hh){
  var r=await Promise.all([
    function(){return sbPub.from("tariffs").select("*").eq("household_id",hh);},
    function(){return sbPub.from("abschlag_changes").select("*").eq("household_id",hh);},
    function(){return sbPub.from("documents").select("id,household_id,category,kind,filename,mime_type,storage_path,tariff_id,created_at,sk:extracted->>sonderkuendigungBis").eq("household_id",hh);},
    function(){return sbPub.from("settlements").select("id,household_id,category,period_from,period_to,ergebnis,anbieter,created_at").eq("household_id",hh);}
  ].map(mitWiederholung));
  return {fehler:r[0].error||r[1].error||null,tarife:r[0].data||[],aenderungen:r[1].data||[],
    doks:r[2].error?null:(r[2].data||[]).filter(function(d){return d.household_id===hh;})
      .sort(function(a,b){return String(a.created_at||"")<String(b.created_at||"")?1:-1;}),
    abr:r[3].error?null:(r[3].data||[]).filter(function(x){return x.household_id===hh&&x.period_to;})
      .sort(function(a,b){return String(a.period_to)<String(b.period_to)?1:-1;})};
}
async function ladeEnergie(){
  if(!HH){ENERGIE={};AT_DOKS=[];AT_ABR=[];return;}
  var hh=HH.id;
  if(TEIL_HAUS.energie!==hh){ENERGIE={};AT_DOKS=[];AT_ABR=[];}
  var r=await atAbfragen(hh);
  if(!HH||HH.id!==hh)return;   /* Haus inzwischen gewechselt */
  if(r.doks)AT_DOKS=r.doks;
  if(r.abr)AT_ABR=r.abr;
  if(teilDa("energie",hh,r.fehler)){ENERGIE_ROH={hh:hh,tag:"",tarife:r.tarife,aenderungen:r.aenderungen};energieHeute();teileMelden();}
}
/* Preis und Abschlag gelten für einen Tag: Nach Mitternacht aus denselben Daten für heute neu bestimmen (1.40.1) */
var ENERGIE_ROH=null;   /* {hh, tag, tarife, aenderungen} */
function energieHeute(){
  var r=ENERGIE_ROH,heute=todayISO();
  if(!r||r.tag===heute||!HH||r.hh!==HH.id||TEIL_HAUS.energie!==HH.id)return;
  r.tag=heute;ENERGIE=energieAuswerten(r.tarife,r.aenderungen,heute);
}
/* Wie AllTrack: Es gilt der jüngste Tarif mit „gültig ab“ bis heute (am selben Tag der zuletzt angelegte).
   Der Abschlag ist der jüngste Eintrag aus Tarifen und Abschlagsänderungen bis heute – am selben Tag gewinnt die Änderung.
   Gilt noch kein Tarif, zeigt All-Home den nächsten. */
function energieAuswerten(tarife,aenderungen,heute){
  var aus={},nach={};
  (tarife||[]).forEach(function(x){if(x&&x.category)(nach[x.category]=nach[x.category]||[]).push(x);});
  Object.keys(nach).forEach(function(cat){
    var ts=nach[cat].slice().sort(function(a,b){var x=String(a.gueltig_ab||""),y=String(b.gueltig_ab||"");
      return x===y?(String(a.erstellt_am||"")<String(b.erstellt_am||"")?1:-1):(x<y?1:-1);});
    var tar=ts.find(function(x){return String(x.gueltig_ab||"")<=heute;})||ts[ts.length-1];
    var ev=ts.map(function(x){return {d:String(x.gueltig_ab||""),b:x.abschlag,r:0,o:String(x.erstellt_am||"")};})
      .concat((aenderungen||[]).filter(function(a){return a&&a.category===cat;}).map(function(a){return {d:String(a.gueltig_ab||""),b:a.betrag,r:1,o:String(a.erstellt_am||"")};}))
      .filter(function(e){return e.b!=null;})
      .sort(function(a,b){if(a.d!==b.d)return a.d<b.d?1:-1;if(a.r!==b.r)return a.r<b.r?1:-1;return a.o<b.o?1:-1;});
    function abschlagAm(tag){return ev.find(function(e){return e.d<=tag;});}
    var jetzt=abschlagAm(heute);
    aus[cat]=Object.assign({},tar,{abschlag:jetzt?jetzt.b:tar.abschlag,abschlag_ab:jetzt?jetzt.d:(tar.gueltig_ab||null)});
    var fut=ts.filter(function(x){return String(x.gueltig_ab||"")>heute;});
    if(fut.length&&String(tar.gueltig_ab||"")<=heute){
      var d0=String(fut[fut.length-1].gueltig_ab),kom=fut.find(function(x){return String(x.gueltig_ab)===d0;});
      var dann=abschlagAm(d0);
      aus[cat].kommend=Object.assign({},kom,{abschlag:dann?dann.b:kom.abschlag});
    }
  });
  return aus;
}
function energieInfo(art){
  var r=ENERGIE[art];
  if(!r)return null;
  return {
    anbieter:r.anbieter||null,
    abschlag:numOrNull(r.abschlag),                                  /* € im Monat */
    arbeitspreisCt:r.arbeitspreis!=null?numOrNull(r.arbeitspreis)*100:null, /* € → ct */
    grundpreisMon:r.grundpreis_jahr!=null?numOrNull(r.grundpreis_jahr)/12:null,
    kundennummer:r.kundennummer||(r.kommend&&atGleich(r.anbieter,r.kommend.anbieter)?r.kommend.kundennummer:null)||null,
    vertragsstart:r.vertragsstart||null,
    laufzeit:r.laufzeit||null,
    kuendigungsfrist:r.kuendigungsfrist||null,
    ab:r.gueltig_ab||null,
    abschlagAb:r.abschlag_ab||null
  };
}
/* ---- Aus AllTrack nur zum Ansehen (ab 1.18.0): kommender Tarif, letzte Jahresabrechnung, Dokumente ----
   Dokumente liegen in public.documents (Ablage „documents“), Abrechnungen in public.settlements.
   Bearbeitet wird nur in AllTrack. */
var AT_DOKS=[],AT_ABR=[],AT_BUCKET="documents";
var AT_ART={tarif:"Vertrag oder Tarif",abrechnung:"Jahresabrechnung",beleg:"Beleg"};
function atGleich(a,b){
  a=String(a||"").toLowerCase().replace(/[^a-z0-9äöüß]/g,"");b=String(b||"").toLowerCase().replace(/[^a-z0-9äöüß]/g,"");
  return !!a&&!!b&&(a.indexOf(b)>=0||b.indexOf(a)>=0);
}
function atTagVor(iso){
  var p=String(iso).slice(0,10).split("-").map(Number);
  return todayISOvon(new Date(p[0],p[1]-1,p[2]-1));
}
/* Steigt der Preis beim selben Anbieter, gilt ein Sonderkündigungsrecht:
   Frist aus dem Brief, sonst bis zum Tag vor der Erhöhung (wie AllTrack) */
function atKommend(cat){
  var r=ENERGIE[cat],k=r&&r.kommend;if(!k)return null;
  var preis=function(x){return numOrNull(cat==="wasser"?x.wasser_kanal:x.arbeitspreis);};
  var pa=preis(r),pn=preis(k),ga=numOrNull(r.grundpreis_jahr),gn=numOrNull(k.grundpreis_jahr);
  var hoch=(pa!=null&&pn!=null&&pn>pa+1e-9)||(ga!=null&&gn!=null&&gn>ga+0.005);
  var runter=(pa!=null&&pn!=null&&pn<pa-1e-9)||(ga!=null&&gn!=null&&gn<ga-0.005);
  var erh=hoch&&!runter&&atGleich(r.anbieter,k.anbieter);
  var brief=AT_DOKS.find(function(d){return String(d.tariff_id)===String(k.id)&&d.sk&&istIsoDatum(String(d.sk).slice(0,10));});
  return {ab:String(k.gueltig_ab).slice(0,10),anbieter:k.anbieter||r.anbieter||"",preis:pn,abschlag:numOrNull(k.abschlag),erhoehung:erh,
    frist:erh?(brief?String(brief.sk).slice(0,10):atTagVor(k.gueltig_ab)):null};
}
function atKommendHtml(cat){
  var k=atKommend(cat);if(!k)return "";
  var teile=[];
  if(k.preis!=null)teile.push(cat==="wasser"?num(k.preis,4)+" €/m³":num(k.preis*100,3)+" ct/kWh");
  if(k.abschlag!=null)teile.push(t("Abschlag")+" "+eur(k.abschlag));
  var frist=k.frist&&k.frist>=todayISO()?k.frist:null;
  return '<div class="sug '+(k.erhoehung?"warn":"info")+'" style="margin-top:12px"><span class="si">'+ic(k.erhoehung?"trendUp":"calendar")+'</span><div class="sb2">'+
    '<div class="st">'+esc(k.erhoehung?tf("Preiserhöhung ab {0}",fmtDate(k.ab)):tf("Neuer Tarif ab {0}",fmtDate(k.ab)))+'</div>'+
    '<div class="sx">'+esc((k.anbieter?k.anbieter+" · ":"")+teile.join(" · "))+'</div>'+
    (frist?'<div class="sx"><b>'+esc(tf("Sonderkündigung bis {0} möglich",fmtDate(frist)))+'</b></div>':"")+
  '</div></div>';
}
function atAbrHtml(cat){
  var s=AT_ABR.find(function(x){return x.category===cat;});if(!s)return "";
  var e=numOrNull(s.ergebnis);
  return '<div class="sect">'+t("Letzte Jahresabrechnung")+'</div><section class="card">'+
    '<a class="trow" href="'+esc(ALLTRACK_URL+"#/abrechnung?id="+encodeURIComponent(s.id))+'" data-a="alltrack-oeffnen">'+
      '<span class="dot '+(e==null?"gray":(e>=0?"green":"red"))+'"></span>'+
      '<span class="tb"><span class="tn">'+esc((s.period_from?fmtDate(s.period_from)+" – ":"")+fmtDate(s.period_to))+'</span>'+
      '<span class="tx">'+esc((s.anbieter?s.anbieter+" · ":"")+(e==null?"–":t(e>=0?"Guthaben":"Nachzahlung")))+'</span></span>'+
      '<span class="tw">'+(e==null?"":esc((e>=0?"+":"−")+eur(Math.abs(e))))+'</span></a></section>';
}
function atDokHtml(cat){
  var l=AT_DOKS.filter(function(d){return d.category===cat;});if(!l.length)return "";
  return '<div class="sect">'+t("Dokumente aus AllTrack")+'<span class="more">'+l.length+'</span></div><section class="card"><div class="dlist">'+
    l.map(atDokZeile).join("")+'</div></section>';
}
function atDokZeile(d){
  return '<button class="drow3" type="button" data-a="at-doc" data-id="'+esc(d.id)+'"><span class="di">'+ic("doc",16)+'</span>'+
    '<span class="db"><span class="dn">'+esc(d.filename||t("Dokument"))+'</span><span class="dm"><span>'+esc(t(AT_ART[d.kind]||"Dokument"))+'</span>'+
    '<span>'+fmtDate(tsTag(d.created_at))+'</span></span></span>'+
    '<span class="go">'+ic("right",16)+'</span></button>';
}
async function atDokAnzeigen(id){
  var d=AT_DOKS.find(function(x){return String(x.id)===String(id);});if(!d)return;
  if(istApp()){appDokAnsicht({id:"at:"+d.id,filename:d.filename,mime_type:d.mime_type,storage_path:d.storage_path,created_at:d.created_at,_bucket:AT_BUCKET});return;}
  try{
    var r=await sb.storage.from(AT_BUCKET).createSignedUrl(d.storage_path,120);
    if(r.error)throw r.error;
    window.open(r.data.signedUrl,"_blank","noopener");
  }catch(e){toast(t("Konnte Dokument nicht öffnen")+": "+errMsg(e),true);}
}
/* Gespiegelte Bereiche, jeder einmal: [{k: Vertragsart, sp: Bereich in AllTrack}] */
function atBereiche(){
  var schon={},raus=[];
  Object.keys(ARTEN).forEach(function(k){var sp=spiegelArt(k);if(sp&&!schon[sp]){schon[sp]=1;raus.push({k:k,sp:sp});}});
  return raus;
}
/* Termine je gespiegeltem Bereich: Preiserhöhung samt Sonderkündigung bzw. neuer Tarif, dazu (1.32.0) der letzte
   Kündigungstag oder das Tarifende */
function atTermine(){
  var raus=[],heute=todayISO();
  atBereiche().forEach(function(b){
    var k=b.k,sp=b.sp,a=artInfo(k),x=atKommend(sp),y=atFrist(sp);
    if(x){
      var fr=x.frist&&x.frist>=heute?x.frist:null,d=daysUntil(fr||x.ab);
      if(d!=null&&d>=0)raus.push({days:d,level:ampel(d),icon:a.icon,titel:a.label+(x.anbieter?" · "+x.anbieter:""),
        text:fr?tf("Preiserhöhung ab {0} · Sonderkündigung bis {1}",fmtDate(x.ab),fmtDate(fr)):tf(x.erhoehung?"Preiserhöhung ab {0}":"Neuer Tarif ab {0}",fmtDate(x.ab)),
        href:"#/art?k="+k});
    }
    if(y){var dy=daysUntil(y.datum);
      raus.push({days:dy,level:ampel(dy),icon:a.icon,titel:a.label+(y.anbieter?" · "+y.anbieter:""),text:atFristText(y),href:"#/art?k="+k});}
  });
  return raus;
}
/* AllTrack-Tarif mit fester Laufzeit (12 oder 24 Monate; Laufzeit, Beginn und Frist pflegt AllTrack). Gerechnet wie
   bei eigenen Verträgen: Ende = letzter Tag der Laufzeit, Frist davor (Wochen als Tage, Monate mit Monatsende).
   AllTrack rechnet ab 7.11.0 genauso. */
function atLaufzeit(sp){
  var e=energieInfo(sp);if(!e||(e.laufzeit!=="12"&&e.laufzeit!=="24"))return null;
  var start=istIsoDatum(e.vertragsstart)?String(e.vertragsstart).slice(0,10):(istIsoDatum(e.ab)?String(e.ab).slice(0,10):null);
  if(!start)return null;
  var ende=laufzeitEnde(start,Number(e.laufzeit)),kf=e.kuendigungsfrist;
  /* Frist nicht eingetragen (1.36.0): 1 Monat annehmen (§ 309 Nr. 9 BGB) und dazusagen; „keine / jederzeit“ ist eine Angabe */
  var bekannt=["keine","2wochen","4wochen","6wochen","1monat","3monate"].indexOf(kf)>=0;
  var frist=kf==="2wochen"?plusTage(ende,-14):kf==="4wochen"?plusTage(ende,-28):kf==="6wochen"?plusTage(ende,-42):
    kf==="1monat"||!bekannt?kuendigungBis(ende,1):kf==="3monate"?kuendigungBis(ende,3):ende;
  return {anbieter:e.anbieter||"",ende:ende,frist:frist,angenommen:!bekannt};
}
/* Was steht als Nächstes an: erst der letzte Kündigungstag, danach das Tarifende (dann monatlich kündbar) */
function atFrist(sp){
  var l=atLaufzeit(sp),heute=todayISO();if(!l)return null;
  if(l.frist>=heute)return {art:"frist",datum:l.frist,anbieter:l.anbieter,angenommen:l.angenommen};
  if(l.ende>=heute)return {art:"ende",datum:l.ende,anbieter:l.anbieter};
  return null;
}
function atAngenommen(l){return angenommenZusatz(l.angenommen?1:null);}
function angenommenZusatz(kf){return kf!=null?" ("+angenommenTxt(kf)+")":"";}
function atFristText(y){return y.art==="frist"?t("Letzter Kündigungstag")+" · "+fmtDate(y.datum)+atAngenommen(y):tf("Tarif endet am {0} · Zeit für einen Vergleich",fmtDate(y.datum));}
function atLaufzeitKv(sp){
  var l=atLaufzeit(sp),heute=todayISO();if(!l||l.ende<heute)return "";
  return (l.frist>=heute?kv(t("Letzter Kündigungstag"),esc(fmtDate(l.frist)+atAngenommen(l))):"")+kv(t("Laufzeit bis"),fmtDate(l.ende));
}
/* ---- Ist die AllTrack-Verbindung für dieses Haus an? ----
   household_setup.alltrack: true an, false aus, null automatisch (an, sobald
   AllTrack für dieses Haus Tarife führt). All-Home funktioniert auch ganz ohne. */
function alltrackModus(){var v=SETUP?SETUP.alltrack:null;return v===true?"an":(v===false?"aus":"auto");}
function alltrackHatDaten(){return Object.keys(ENERGIE||{}).length>0;}
function alltrackAn(){var m=alltrackModus();return m==="an"||(m==="auto"&&alltrackHatDaten());}
/* Wird diese Art gespiegelt? Wenn die Verbindung an ist und AllTrack dafür einen
   Tarif hat. Dann gilt AllTrack: eigene Einträge dieser Art bleiben sichtbar
   (Art-Ansicht), zählen aber nicht zu den Kosten – sonst stünde alles doppelt da. */
function spiegelArt(k){
  var a=ARTEN[k];
  if(!a||!a.spiegel||!alltrackAn()||!ENERGIE[a.spiegel])return null;
  return a.spiegel;
}
async function setzeAlltrack(modus){
  var wert=modus==="an"?true:(modus==="aus"?false:null);
  if(!HH)return;
  try{
    var reihe={household_id:HH.id,alltrack:wert,arten:aktiveArten(),eingerichtet:!!(SETUP&&SETUP.eingerichtet),updated_at:new Date().toISOString()};
    var r=await sb.from("household_setup").upsert(reihe).select("*").single();
    if(r&&r.error)throw r.error;
    SETUP=(r&&r.data)||Object.assign({},SETUP,reihe);
    closeModal(true);render();
    toastOk(t("Gespeichert"));
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
function alltrackStatus(){
  var m=alltrackModus(),an=alltrackAn();
  var arten=["strom","gas","wasser"].filter(function(k){return !!spiegelArt(k);}).map(function(k){return artInfo(k).label;});
  if(m==="aus")return t("Aus – alles wird in All-Home geführt");
  var was=arten.length?arten.join(", ")+" "+t("aus AllTrack"):t("nichts gespiegelt");
  if(m==="an")return t("An")+" · "+was;
  return t("Automatisch")+" · "+(an?was:t("keine Daten in AllTrack"));
}
function alltrackBlatt(){
  var m=alltrackModus();
  var opt=[["auto",t("Automatisch"),t("An, sobald AllTrack für dieses Haus Tarife hat.")],
           ["an",t("An"),t("Strom, Gas und Wasser kommen aus AllTrack und werden dort gepflegt.")],
           ["aus",t("Aus"),t("Alles in All-Home führen. AllTrack bleibt unberührt.")]];
  openModal('<h2 class="mhead">'+t("AllTrack-Verbindung")+'</h2>'+
    '<div class="mlist">'+opt.map(function(o){
      return '<button class="setupcat'+(o[0]===m?" on":"")+'" data-a="alltrack-set" data-v="'+o[0]+'">'+ic("link")+
        '<span style="min-width:0;flex:1"><span class="hhw">'+esc(o[1])+'</span><span class="hhwa" style="white-space:normal">'+esc(o[2])+'</span></span>'+
        '<span class="ck">'+ic("check",18)+'</span></button>';
    }).join("")+'</div>'+
    blattZu());
}
/* Monatskosten der gespiegelten Energie (für die Haushaltskosten); ein Tarif, der erst beginnt, zählt noch nicht (1.36.0) */
function energieKuenftig(e){return !!(e&&istIsoDatum(e.ab)&&String(e.ab).slice(0,10)>todayISO());}
function energieMonat(art){var e=energieInfo(art);return (e&&e.abschlag&&!energieKuenftig(e))?e.abschlag:0;}

/* ---- Persönliche Einstellungen (Sprache, Modell, Vorschläge) ---- */
async function ladePrefs(){
  PREFS={};PREFS_DA=false;WEG=null;
  var lok="de";try{lok=localStorage.getItem("ah_lang")||"de";}catch(e){}
  curLang=(lok==="ru")?"ru":"de";applyLangAttr();
  if(!me)return;
  try{
    var r=await sb.from("user_settings").select("*").eq("user_id",me.id).maybeSingle();
    if(r&&!r.error&&r.data){
      PREFS=r.data;
      if(r.data.ai_level)try{localStorage.setItem("ah_ki",r.data.ai_level);}catch(e){}
      if(r.data.lang){curLang=(r.data.lang==="ru")?"ru":"de";applyLangAttr();
        try{localStorage.setItem("ah_lang",curLang);}catch(e){}}
    }
    if(r&&!r.error){PREFS_DA=true;wegAbgleichen();}
  }catch(e){}
}
async function setzeSprache(v){
  v=(v==="ru")?"ru":"de";
  if(v===curLang)return;
  curLang=v;applyLangAttr();
  try{localStorage.setItem("ah_lang",v);}catch(e){}
  render();toastOk(t("Sprache umgestellt"));
  if(!me)return;
  try{
    var r=await sb.from("user_settings").upsert({user_id:me.id,lang:v,updated_at:new Date().toISOString()});
    if(r&&r.error)throw r.error;
  }catch(e){toast(t("Sprache konnte nicht dauerhaft gespeichert werden.")+" "+errMsg(e),true);}
}

/* ---- Alles laden ----
   Schlägt etwas fehl, merkt sich LADEFEHLER den Grund; die Oberfläche zeigt ihn
   dann offen an, statt eine leere App zu malen. Fällt nur ein Teil aus
   (Personen, Nebenkosten, Erledigtes, AllTrack), sagt das teilFehltHtml(). */
var LADEFEHLER=null;
async function ladeAlles(){
  LADEFEHLER=null;
  /* Sprache und Häuser zuerst (alles Weitere hängt am aktiven Haus), dann alles gleichzeitig */
  await Promise.all([ladePrefs(),ladeHaushalte()]);
  await Promise.all([ladeRollen(),ladeLogos(),ladeAppAdmin(),ladeSetup(),ladeDaten(),ladeEnergie()]);
}

/* ================= Anmeldung =================
   Der Anmelde-Bildschirm bleibt bewusst immer deutsch: die Sprache liegt pro
   Benutzer in der Datenbank und ist vor dem Login unbekannt. */
var AUTH_MODE="login";
var AUTH_CODE=null;   /* {mail, art:"recovery"|"signup"} – wofür der Code aus der Mail gilt */
var AUTH_HINWEIS="";      /* einmalige Meldung auf dem Anmelde-Bildschirm (z. B. abgelaufener Link) */
var RESET_WARTET=false;   /* Passwort-Code wird geprüft: SIGNED_IN kommt vor der Antwort und darf die App noch nicht öffnen */
var AUTH_KOPF='<div class="auth"><form class="authc" id="authForm" novalidate><img class="logo" src="icon.svg?v=3" alt="">';
var AUTH_LINK_ALT="Der Link aus der Mail ist abgelaufen oder wurde schon benutzt. Bitte fordere einen neuen an.";
function authMailFeld(wert){return '<label class="fld"><span>E-Mail</span><input class="inp" id="a_mail" type="email" autocomplete="username" inputmode="email"'+(wert==null?"":' value="'+esc(wert)+'"')+'></label>';}
function authHtml(){
  var reset=AUTH_MODE==="reset";
  if(AUTH_MODE==="signup")return signupHtml();
  if(AUTH_MODE==="code")return codeHtml();
  return AUTH_KOPF+
    '<h1>'+(reset?"Neues Passwort":"All-Home")+'</h1>'+
    '<p>'+(reset?"Vergib jetzt ein neues Passwort.":"Verträge, Dokumente und Fristen deines Haushalts – an einem Ort.")+'</p>'+
    (reset
      ?'<label class="fld"><span>Neues Passwort</span><input class="inp" id="a_new" type="password" autocomplete="new-password" minlength="10"></label>'+
       '<div class="amsg" id="amsg"></div><button class="btn lg full" type="submit" data-mode="setpass">Passwort speichern</button>'+
       '<div class="arow"><button type="button" class="lnk" data-a="reset-abbruch">Abbrechen</button></div>'
      :authMailFeld()+
       '<label class="fld"><span>Passwort</span><input class="inp" id="a_pass" type="password" autocomplete="current-password"></label>'+
       '<div class="amsg'+(AUTH_HINWEIS?" err":"")+'" id="amsg">'+esc(AUTH_HINWEIS)+'</div><button class="btn lg full" type="submit" data-mode="login">Anmelden</button>'+
       '<div class="arow"><button type="button" class="lnk" data-a="signup">Neues Konto</button><button type="button" class="lnk" data-a="forgot">Passwort vergessen?</button></div>')+
  appVersionZeile()+'</form></div>';
}
/* Code aus der Mail: geht in der App und im Browser, auch wenn der Link in einer anderen App aufgeht */
function codeHtml(){
  var neu=AUTH_CODE&&AUTH_CODE.art==="signup";
  return AUTH_KOPF+
    '<h1>Code aus der Mail</h1>'+
    '<p>'+(neu?"Zum Bestätigen deiner E-Mail-Adresse.":"Zum Zurücksetzen deines Passworts.")+'</p>'+
    authMailFeld((AUTH_CODE&&AUTH_CODE.mail)||"")+
    '<label class="fld"><span>Code</span><input class="inp" id="a_code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="12"></label>'+
    '<div class="amsg" id="amsg"></div><button class="btn lg full" type="submit" data-mode="code">Bestätigen</button>'+
    '<div class="arow"><button type="button" class="lnk" data-a="auth-login">Zur Anmeldung</button><button type="button" class="lnk" data-a="code-neu">Neuen Code senden</button></div>'+
  appVersionZeile()+'</form></div>';
}
/* Neues Konto: Vor- und Nachname gehen an den Administrator, der das Konto freigibt */
function signupHtml(){
  return AUTH_KOPF+
    '<h1>Neues Konto</h1>'+
    '<p>Nach der Bestätigung deiner E-Mail-Adresse gibt der Administrator dein Konto frei.</p>'+
    '<div class="two"><label class="fld"><span>Vorname</span><input class="inp" id="a_vorname" type="text" autocomplete="given-name" maxlength="80"></label>'+
    '<label class="fld"><span>Nachname</span><input class="inp" id="a_nachname" type="text" autocomplete="family-name" maxlength="80"></label></div>'+
    authMailFeld()+
    '<label class="fld"><span>Passwort</span><input class="inp" id="a_pass" type="password" autocomplete="new-password" minlength="10"></label>'+
    '<div class="amsg" id="amsg"></div><button class="btn lg full" type="submit" data-mode="signup">Konto anlegen</button>'+
    '<div class="arow"><button type="button" class="lnk" data-a="auth-login">Ich habe schon ein Konto</button></div>'+
  '</form></div>';
}
function authMsg(txt,kind){AUTH_HINWEIS="";var m=$("#amsg");if(m){m.textContent=txt||"";m.className="amsg"+(kind?" "+kind:"");}}
function loginFehler(e){
  var m=errMsg(e);
  if(/invalid login/i.test(m))return "E-Mail oder Passwort ist falsch.";
  if(/email not confirmed/i.test(m))return "Bitte bestätige zuerst deine E-Mail-Adresse.";
  if(/already registered|already been registered/i.test(m))return "Für diese E-Mail gibt es bereits ein Konto. Bitte anmelden.";
  if(/rate limit|too many/i.test(m))return "Zu viele Versuche. Bitte kurz warten.";
  return m;
}
async function doLogin(){
  var mail=($("#a_mail").value||"").trim(),pass=$("#a_pass").value||"";
  if(!mail||!pass){authMsg("Bitte E-Mail und Passwort eingeben.","err");return;}
  authMsg("Anmeldung läuft …");
  try{
    var r=await sb.auth.signInWithPassword({email:mail,password:pass});
    if(r.error){authMsg(loginFehler(r.error),"err");return;}
    authMsg("");
  }catch(e){authMsg(loginFehler(e),"err");}
}
async function doSignup(){
  var mail=($("#a_mail").value||"").trim(),pass=$("#a_pass").value||"";
  var vn=(($("#a_vorname")||{}).value||"").trim(),nn=(($("#a_nachname")||{}).value||"").trim();
  if(!vn||!nn){authMsg("Bitte Vor- und Nachname eingeben.","err");return;}
  if(!mail||!pass){authMsg("Bitte E-Mail und Passwort eingeben.","err");return;}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)){authMsg("Bitte eine gültige E-Mail-Adresse eingeben.","err");return;}
  if(pass.length<10){authMsg("Das Passwort muss mindestens 10 Zeichen haben.","err");return;}
  authMsg("Konto wird erstellt …");
  try{
    var r=await sb.auth.signUp({email:mail,password:pass,options:{emailRedirectTo:location.origin+location.pathname,data:{vorname:vn.slice(0,80),nachname:nn.slice(0,80),app:"all-home"}}});
    if(r.error){authMsg(loginFehler(r.error),"err");return;}
    if(r.data&&r.data.session){authMsg("Konto erstellt – du wirst angemeldet …","ok");return;}
    AUTH_CODE={mail:mail,art:"signup"};AUTH_MODE="code";render();
    authMsg("Fast fertig! Bitte bestätige deine E-Mail-Adresse: Code aus unserer Mail an "+mail+" eingeben oder den Link öffnen. Danach gibt der Administrator dein Konto frei.","ok");
  }catch(e){authMsg(loginFehler(e),"err");}
}
async function doForgot(){
  var mail=($("#a_mail").value||"").trim();
  if(!mail){authMsg("Bitte zuerst deine E-Mail-Adresse eingeben.","err");return;}
  authMsg("E-Mail wird gesendet …");
  try{
    var r=await sb.auth.resetPasswordForEmail(mail,{redirectTo:location.origin+location.pathname});
    if(r.error){authMsg(loginFehler(r.error),"err");return;}
    /* Der Server sagt aus Datenschutzgründen nicht, ob es die Adresse gibt – darum ehrlich formulieren */
    AUTH_CODE={mail:mail,art:"recovery"};AUTH_MODE="code";render();
    authMsg("Falls es ein Konto mit "+mail+" gibt, ist jetzt eine E-Mail unterwegs. Code hier eingeben oder den Link in der Mail öffnen. Nichts angekommen? Spam-Ordner prüfen.","ok");
  }catch(e){authMsg(loginFehler(e),"err");}
}
async function doCode(){
  var mail=($("#a_mail").value||"").trim(),code=($("#a_code").value||"").replace(/\D/g,"");
  if(!mail){authMsg("Bitte deine E-Mail-Adresse eingeben.","err");return;}
  if(code.length<6||code.length>10){authMsg("Bitte den Code aus der Mail eingeben (nur Ziffern).","err");return;}
  var art=(AUTH_CODE&&AUTH_CODE.art)||"recovery";
  authMsg("Code wird geprüft …");
  if(art==="recovery")RESET_WARTET=true;
  try{
    var r=await sb.auth.verifyOtp({email:mail,token:code,type:art});
    if(r.error){RESET_WARTET=false;authMsg(/expired|invalid/i.test(errMsg(r.error))?"Der Code ist falsch oder abgelaufen.":loginFehler(r.error),"err");return;}
    AUTH_CODE=null;
    if(art==="recovery"){AUTH_MODE="reset";RESET_WARTET=false;render();authMsg("Code bestätigt – jetzt das neue Passwort.","ok");}
    else{AUTH_MODE="login";authMsg("E-Mail bestätigt","ok");}
  }catch(e){RESET_WARTET=false;authMsg(loginFehler(e),"err");}
}
async function codeNeuSenden(){
  var mail=($("#a_mail").value||"").trim();
  if(!mail){authMsg("Bitte deine E-Mail-Adresse eingeben.","err");return;}
  var art=(AUTH_CODE&&AUTH_CODE.art)||"recovery";
  try{
    var r=art==="signup"?await sb.auth.resend({type:"signup",email:mail,options:{emailRedirectTo:location.origin+location.pathname}})
                        :await sb.auth.resetPasswordForEmail(mail,{redirectTo:location.origin+location.pathname});
    if(r.error){authMsg(loginFehler(r.error),"err");return;}
    AUTH_CODE={mail:mail,art:art};
    authMsg("Neuer Code ist unterwegs.","ok");
  }catch(e){authMsg(loginFehler(e),"err");}
}
async function doSetPass(){
  var p=$("#a_new").value||"";
  if(p.length<10){authMsg("Das Passwort muss mindestens 10 Zeichen haben.","err");return;}
  authMsg("Passwort wird gespeichert …");
  try{
    var r=await sb.auth.updateUser({password:p});
    if(r.error){authMsg(loginFehler(r.error),"err");return;}
    AUTH_MODE="login";
    try{history.replaceState(null,"",location.pathname);}catch(e){}
    /* Die Sitzung aus Link/Code ist gültig – jetzt erst in die App */
    if(me){await starteSitzung();toastOk("Passwort geändert");}
    else{render();authMsg("Passwort geändert","ok");}
  }catch(e){authMsg(loginFehler(e),"err");}
}
/* Nur dieses Gerät abmelden; andere beendet man unter „Angemeldete Geräte“. Ohne Netz und mit abgelaufener Anmeldung bricht
   die Bibliothek ab, ohne etwas zu löschen: dann räumt die zweite Zeile die Anmeldung selbst weg. */
async function sitzungBeenden(){
  try{await Promise.race([sb.auth.signOut({scope:"local"}),new Promise(function(r){setTimeout(r,5000);})]);}catch(e){}
  try{if(sb.auth.storageKey)localStorage.removeItem(sb.auth.storageKey);}catch(e){}
}
/* Neues Passwort doch nicht vergeben: die Sitzung aus Link/Code beenden, zurück zur Anmeldung */
async function resetAbbrechen(){
  AUTH_MODE="login";RESET_WARTET=false;
  try{history.replaceState(null,"",location.pathname);}catch(e){}
  me=null;
  await sitzungBeenden();
  render();
}
async function doLogout(){
  if(SCAN)scannerAus();
  await entwurfLoeschen();
  await appAbmelden();
  await sitzungBeenden();
  me=null;HH=null;SETUP=null;CONTRACTS=[];DOCS=[];PERSONS=[];ENERGIE={};
  FREIGABE=null;IST_SUPERADMIN=false;REG=null;ZT=null;AUTH_MODE="login";
  curLang="de";applyLangAttr();   /* Anmelde-Bildschirm ist immer deutsch */
  authMsg("");render();
  /* Neu laden leert jeden Zwischenspeicher (Berichte, KI-Kosten, Entwürfe, Scans) – nichts bleibt im Speicher */
  try{location.reload();}catch(e){}
}

/* ================= Verträge einer Art ================= */
/* Ohne Archiv (beendete Verträge stehen unter #/archiv); mitArchiv=true: alle */
function vertraegeDerArt(k,mitArchiv){
  return CONTRACTS.filter(function(c){return (c.art||"sonstiges")===k&&(mitArchiv||!imArchiv(c));});
}
function artMonatskosten(k){
  var sp=spiegelArt(k);
  if(sp)return energieMonat(sp);
  return vertraegeDerArt(k).reduce(function(s,c){return s+monatskosten(c);},0);
}
/* Monatskosten je Posten: angehakte Arten (gespiegelte aus AllTrack) und
   „Weitere“ für Verträge ohne angehakte Art. Start und Kostenseite nutzen beide das. */
function weitereVertraege(){
  return CONTRACTS.filter(function(c){var k=c.art||"sonstiges";return !imArchiv(c)&&(k==="sonstiges"||!ARTEN[k]||!artAktiv(k));});
}
function kostenPosten(){
  var posten=[];
  /* Ziel beim Antippen: der eine Vertrag oder die Liste der Art */
  function ziel(l,sonst){return l.length===1?"#/vertrag?id="+l[0].id:sonst;}
  function kostet(c){return monatskosten(c)>0;}
  aktiveArten().forEach(function(k){
    var m=artMonatskosten(k);
    if(m>0)posten.push({k:k,label:artInfo(k).label,icon:artInfo(k).icon,m:m,href:ziel(spiegelArt(k)?[]:vertraegeDerArt(k).filter(kostet),"#/art?k="+k)});
  });
  var weitere=weitereVertraege().filter(kostet);
  if(weitere.length)posten.push({k:"weitere",label:t("Weitere"),icon:"doc",m:weitere.reduce(function(s,c){return s+monatskosten(c);},0),href:ziel(weitere,"#/vertraege?g=weitere")});
  /* Nebenkosten-Vorauszahlung aus dem Mietvertrag – die „zweite Miete“ */
  var nkm=nkVorauszahlungMonat();
  if(nkm>0)posten.push({k:"nebenkosten",label:t("Nebenkosten-Vorauszahlung"),icon:"beleg_haus",m:nkm,href:"#/nebenkosten"});
  return posten.sort(function(a,b){return b.m-a.m;});
}
/* Laufender Vertrag ohne Betrag, obwohl seine Art etwas kostet: Die Summe ist dann zu niedrig (1.40.0).
   Konten und Handwerker haben oft wirklich keinen festen Betrag. */
function brauchtBetrag(c){
  var k=c.art||"sonstiges",p=(ART_PROFIL[k]||{}).p;
  return zaehltJetzt(c)&&grundfeld(k,"kosten")&&p!=="konto"&&p!=="dienst"&&!spiegelArt(k);
}
function betragLuecke(c){
  var a=artInfo(c.art||"sonstiges");
  return {key:"betrag:"+c.id,icon:a.icon,titel:terminTitel(c,a),text:t("Betrag fehlt"),href:"#/formular?id="+c.id};
}
function ohneBetrag(){return CONTRACTS.filter(function(c){return c.kosten==null&&brauchtBetrag(c)&&!istErledigt("betrag:"+c.id);});}
/* Die dringendste Frist einer Art */
function artFrist(k){
  var best=null;
  vertraegeDerArt(k).forEach(function(c){
    if(c.status!=="aktiv")return;
    var f=fristInfo(c);
    if(f.days==null)return;
    if(!best||f.days<best.days)best={days:f.days,level:f.level,c:c,f:f};
  });
  return best;
}

/* ================= Einrichtung: Arten anhaken ================= */
var setupWahl=null;      /* Zwischenstand während der Auswahl */
var SETUP_FEHLER=null;   /* letzter Speicherfehler, bleibt sichtbar stehen */
/* Erststart (1.31.0): drei Fragen statt 53 Häkchen. Die Antworten passen die übliche Vorauswahl an;
   „Selbst auswählen“ zeigt die ganze Liste mit dieser Vorauswahl. Gilt bis zum Neuladen. */
var ERSTSTART={};
function erstFertig(){return !!(ERSTSTART.wohnen&&ERSTSTART.auto&&ERSTSTART.verein);}
function erstArten(){
  var w=ERSTSTART,l=standardArten();
  function weg(k){l=l.filter(function(x){return x!==k;});}
  function dazu(k){if(ARTEN[k]&&l.indexOf(k)<0)l.push(k);}
  if(w.wohnen==="eigentum"){weg("miete");dazu("eigentum");dazu("wohngebaeude");dazu("grundsteuer");}
  if(w.auto==="ja")dazu("kfz_steuer");
  if(w.auto==="nein"){weg("fahrzeug");weg("kfz_vers");}
  if(w.verein==="ja"){dazu("verein");dazu("fitness");}
  return Object.keys(ARTEN).filter(function(k){return l.indexOf(k)>=0;});
}
function erstWahl(k,v){
  var erlaubt={wohnen:["miete","eigentum"],auto:["ja","nein"],verein:["ja","nein"]};
  if(!erlaubt[k]||erlaubt[k].indexOf(v)<0)return;
  ERSTSTART[k]=v;
  if(erstFertig())setupWahl=erstArten();
  render();
  var kn=document.querySelector('[data-a="erst-wahl"][data-k="'+k+'"][data-v="'+v+'"]');
  if(kn)try{kn.focus({preventScroll:true});}catch(e){}
}
function erstFragenHtml(){
  var w=ERSTSTART,fertig=erstFertig(),l=fertig?erstArten():[];
  function frage(k,titel,wahl){
    return '<div class="efrage"><div class="eft" id="ef-'+k+'">'+esc(titel)+'</div>'+
      '<div class="langrow" role="group" aria-labelledby="ef-'+k+'">'+wahl.map(function(o){
        var on=w[k]===o[0];
        return '<button type="button" class="lb'+(on?" on":"")+'" data-a="erst-wahl" data-k="'+k+'" data-v="'+o[0]+'" aria-pressed="'+on+'">'+esc(o[1])+'</button>';
      }).join("")+'</div></div>';
  }
  return seitenTitel(t("Was hat dein Haushalt?"))+
    (SETUP_FEHLER?fehlerKarte(SETUP_FEHLER):"")+
    '<section class="card">'+
      frage("wohnen",t("Wie wohnst du?"),[["miete",t("Zur Miete")],["eigentum",t("Im Eigentum")]])+
      frage("auto",t("Hast du ein Auto?"),[["ja",t("Ja")],["nein",t("Nein")]])+
      frage("verein",t("Verein oder Fitnessstudio?"),[["ja",t("Ja")],["nein",t("Nein")]])+
    '</section>'+
    (fertig?'<div class="sect">'+t("Deine Vertragsarten")+'<span class="more">'+l.length+'</span></div>'+
      '<section class="card"><p class="erstwahl">'+l.map(function(k){return esc(artInfo(k).label);}).join(" · ")+'</p></section>'+
      '<div class="setupbar"><button class="btn lg full" data-a="setup-save">'+ic("check")+' '+t("Los geht’s")+'</button></div>':"")+
    '<div class="factions"><button class="btn ghost full" type="button" data-a="erst-selbst">'+t("Selbst auswählen")+'</button></div>';
}
function viewEinrichten(erstmalig){
  if(erstmalig&&!ERSTSTART.liste)return erstFragenHtml();
  if(!setupWahl)setupWahl=aktiveArten().length?aktiveArten().slice():standardArten();
  var gruppen=GRUPPEN.map(function(g){
    var arten=artenDerGruppe(g.k);
    var an=arten.filter(function(k){return setupWahl.indexOf(k)>=0;}).length;
    return '<div class="grp"><span class="gi">'+sym(g.icon)+'</span>'+t(g.label)+
             '<span class="gn">'+tf("{0} von {1}",an,arten.length)+'</span></div>'+
           '<div class="setupgrid">'+arten.map(function(k){
             var a=artInfo(k),on=setupWahl.indexOf(k)>=0;
             return '<button class="artpick'+(on?" on":"")+'" data-a="art-toggle" data-k="'+k+'">'+
               '<span class="pi">'+sym(a.icon)+'</span>'+
               '<span class="pn">'+esc(a.label)+'</span>'+
               (ARTEN[k].std&&!on?'<span class="rec">'+t("üblich")+'</span>':"")+
               '<span class="ck">'+ic("check",14)+'</span>'+
             '</button>';
           }).join("")+'</div>';
  }).join("");
  return (erstmalig?"":zurueck("#/mehr",t("Mehr")))+
    seitenTitel(t("Was hat dein Haushalt?"))+
    '<p class="hint" style="margin:-8px 2px 16px">'+t("Hake ab, was bei dir läuft. Nur Angehaktes erscheint später in der App – alles andere bleibt dir aus den Augen.")+'</p>'+
    (erstmalig&&!erstFertig()?'<div class="sug info" style="margin-bottom:16px"><span class="si">'+ic("sparkles")+'</span><div class="sb2">'+
        '<div class="st">'+t("Vorausgewählt: das Übliche")+'</div>'+
        '<div class="sx">'+tf("{0} Arten sind vorgeschlagen, weil fast jeder Haushalt sie hat. Korrigiere einfach, was bei dir anders ist.",standardArten().length)+'</div>'+
      '</div></div>':"")+
    (SETUP_FEHLER?fehlerKarte(SETUP_FEHLER):"")+
    gruppen+
    '<div class="setupbar">'+
      '<button class="btn lg full" data-a="setup-save">'+ic("check")+' '+tn(setupWahl.length,"{0} Art übernehmen","{0} Arten übernehmen")+'</button>'+
    '</div>';
}

/* ================= Start (1.26.0): Zu erledigen =================
   Zwei Kacheln (Pro Monat mit dem Jahr, Fristen), höchstens 5 Einträge „Zu erledigen“, die Verwaltungszeile
   für den Superadmin, „Haushalt vervollständigen“ und die drei zuletzt abgelegten Dokumente. */
function viewStart(){
  /* Monatskosten: dieselbe Rechnung wie auf der Kostenseite */
  var mk=kostenPosten().reduce(function(s,p){return s+p.m;},0);
  var fristen=naheTermine(60),offen=aufgabenOffen();
  return topBar()+'<h1 class="sr">'+esc(t("Start"))+'</h1>'+appUpdateKarte()+teilFehltHtml()+
    '<div class="kpis">'+
      '<a class="kpi" href="#/kosten"><div class="kl">'+t("Pro Monat")+'</div><div class="kv">'+eur0(mk)+'</div><div class="ks">'+(energieFehlt()?t("ohne Strom, Gas, Wasser"):tf("{0} im Jahr",eur0(mk*12)))+'</div></a>'+
      '<a class="kpi" href="#/fristen"><div class="kl">'+t("Fristen")+'</div><div class="kv">'+fristen.length+'</div><div class="ks">'+t("in 60 Tagen")+'</div></a>'+
    '</div>'+
    startSpalten(
      '<div class="sect">'+t("Zu erledigen")+(offen.length?'<span class="more">'+offen.length+'</span>':"")+'</div>'+
      '<section class="card aufliste">'+
        (offen.length?offen.slice(0,5).map(aufgZeile).join("")
          :'<div class="aufleer">'+ic("check",18)+'<span>'+t("Nichts zu tun")+'</span></div>')+
        '<a class="lnk auflnk" href="#/erledigen">'+(offen.length>5?tf("Alle {0} anzeigen",offen.length):t("Alle anzeigen"))+'</a>'+
      '</section>'+
      adminZeile(),
      lueckenKarte()+zuletztBlock());
}
/* Rechner (1.28.0): links „Zu erledigen“, rechts Haushalt vervollständigen und Zuletzt abgelegt; am Handy untereinander */
function startSpalten(links,rechts){
  return rechts?'<div class="spalten"><div class="sp1">'+links+'</div><div class="sp2">'+rechts+'</div></div>':links;
}

/* ================= Verträge: Plätze je Gruppe ================= */
function gruppenSumme(m){return m>0?'<span class="gn">'+eur0(m)+' / '+t("Monat")+'</span>':"";}
/* Betrag am Platz, je Monat; Nebenkosten der Miete stehen klein darunter, sie zählen in der Gruppensumme mit.
   Ein einzelner Vertrag zeigt klein, was tatsächlich abgebucht wird (355 € / Jahr), und seinen Betrag auch schon vor dem Beginn (1.40.2) */
function slotKosten(m,liste){
  var nk=nkVorauszahlungMonat(liste),c=liste.length===1?liste[0]:null,iv="";
  if(c){m=monatsBetrag(c);if(m>0&&INTERVALL[c.kosten_intervall]>1)iv=eur0(numOrNull(c.kosten))+" "+t(INTERVALL_JE[c.kosten_intervall]);}
  return m>0||nk>0?'<span class="scost">'+(m>0?eur0(m):"")+(iv?'<small>'+iv+'</small>':"")+(nk>0?'<small>'+tf("+ {0} NK",eur0(nk))+'</small>':"")+'</span>':"";
}
function viewVertraege(){
  var aktiv=aktiveArten();
  if(!aktiv.length){
    return topBar()+seitenTitel(t("Verträge"))+
      '<section class="card"><div class="empty"><div class="ei">'+ic("doc",28)+'</div>'+
      '<h2>'+t("Noch nichts eingerichtet")+'</h2><p>'+t("Hake einmal ab, welche Verträge dein Haushalt hat.")+'</p>'+
      '<a class="btn" href="#/einrichten" style="margin-top:12px">'+t("Jetzt einrichten")+'</a></div></section>';
  }
  var body=GRUPPEN.map(function(g){
    var arten=artenDerGruppe(g.k).filter(artAktiv);
    if(!arten.length)return "";
    var kosten=arten.reduce(function(s,k){return s+artMonatskosten(k)+(istMiete(k)?nkVorauszahlungMonat(vertraegeDerArt(k)):0);},0);
    return '<div class="grp" id="grp-'+g.k+'"><span class="gi">'+sym(g.icon)+'</span>'+t(g.label)+gruppenSumme(kosten)+'</div>'+
           '<div class="slots">'+arten.filter(function(k){return !artLeer(k);}).map(artSlot).join("")+leerBuendel(g.k,arten.filter(artLeer))+'</div>';
  }).filter(Boolean).join("");
  var weitere=weitereVertraege();
  if(weitere.length)body+='<div class="grp" id="grp-weitere"><span class="gi">'+sym("doc")+'</span>'+t("Weitere")+gruppenSumme(weitere.reduce(function(s,c){return s+monatskosten(c);},nkVorauszahlungMonat(weitere)))+'</div>'+
    '<div class="slots">'+weitere.map(function(c){
      var a=artInfo(c.art||"sonstiges");
      return vertragSlot(c,a,'<span class="ss"><span class="dot '+fristInfo(c).level+'"></span> '+esc(a.label)+'</span>',true);
    }).join("")+'</div>';
  var nArchiv=CONTRACTS.filter(imArchiv).length;
  if(nArchiv)body+='<div class="grp"><span class="gi">'+sym("kiste")+'</span>'+t("Archiv")+'</div>'+
    '<div class="slots"><a class="slot" href="#/archiv"><span class="ai">'+sym("kiste")+'</span>'+
      '<span class="sb3"><span class="sn">'+t("Beendete Verträge")+'</span><span class="ss">'+tn(nArchiv,"{0} Vertrag","{0} Verträge")+'</span></span>'+
      '<span class="srt"><span class="go">'+ic("right",18)+'</span></span></a></div>';
  return topBar()+seitenTitel(t("Verträge"))+body+
    '<div class="factions" style="margin-top:20px">'+
      '<a class="btn ghost" href="#/einrichten">'+ic("tool")+' '+t("Arten anpassen")+'</a>'+
    '</div>';
}
/* Leere Plätze (1.24.0): ab zwei je Gruppe eine Zeile am Gruppenende, aufklappbar; der Zustand gilt bis zum Neuladen */
var LEER_AUF={};
function artLeer(k){return !spiegelArt(k)&&!vertraegeDerArt(k).length;}
function leerBuendel(g,leer){
  if(!leer.length)return "";
  var fehlt=energieFehlt()?leer.filter(function(k){return !!artInfo(k).spiegel;}):[];
  if(fehlt.length)return fehlt.map(artSlot).join("")+leerBuendel(g,leer.filter(function(k){return fehlt.indexOf(k)<0;}));
  if(leer.length===1)return artSlot(leer[0]);
  var auf=!!LEER_AUF[g];
  return '<button class="slot leer leerb" data-a="leer-auf" data-k="'+esc(g)+'" aria-expanded="'+auf+'">'+
      '<span class="ai">'+ic("plus",18)+'</span>'+
      '<span class="sb3"><span class="sn">'+esc(leer.map(function(k){return artInfo(k).label;}).join(", "))+'</span>'+
      '<span class="ss">'+tf("{0} noch leer",leer.length)+'</span></span>'+
      '<span class="srt"><span class="go">'+ic("down",18)+'</span></span></button>'+
    (auf?leer.map(artSlot).join(""):"");
}
/* Start › Gruppe: die Vertragsliste springt zur angetippten Gruppe (#/vertraege?g=…) */
function gruppeSprung(){
  var rt=route();if(rt.name!=="vertraege"||!rt.params.g)return;
  var z=document.getElementById("grp-"+rt.params.g);if(z)z.scrollIntoView({block:"start"});
}
/* Ein einzelner Vertrag als Platz: zeilen = fertiges HTML unter dem Namen */
function vertragSlot(c,a,zeilen,mitKosten){
  return '<a class="slot" href="#/vertrag?id='+c.id+'">'+anbieterKachel(c.anbieter,sym(a.icon))+
    '<span class="sb3"><span class="sn">'+esc(c.anbieter||a.label)+'</span>'+zeilen+'</span>'+
    '<span class="srt">'+(mitKosten?slotKosten(monatskosten(c),[c]):"")+
    '<span class="go">'+ic("right",18)+'</span></span></a>';
}
function dokZahlTxt(c){
  var n=DOCS.filter(function(d){return d.contract_id===c.id;}).length;
  return n?' · '+tf("{0} Dok.",n):"";
}
/* Ein Platz: gefüllt, gespiegelt oder sichtbar leer */
function artSlot(k){
  var a=artInfo(k),liste=vertraegeDerArt(k);
  /* Aus AllTrack gespiegelt – nur wenn die Verbindung an ist und Daten da sind */
  var sp=spiegelArt(k);
  if(sp){
    var e=energieInfo(sp);
    return '<a class="slot mirror" href="#/art?k='+k+'">'+
      anbieterKachel(e.anbieter,sym(a.icon))+
      '<span class="sb3"><span class="sn">'+esc(e.anbieter||a.label)+'</span>'+
      '<span class="ss">'+esc(a.label)+' · '+(energieKuenftig(e)?esc(tf("ab {0}",fmtDate(e.ab)))+' · ':"")+'<span class="mlink">'+t("aus AllTrack")+'</span></span></span>'+
      '<span class="srt">'+(e.abschlag?'<span class="scost">'+eur0(e.abschlag)+'</span>':"")+
      '<span class="go">'+ic("right",18)+'</span></span></a>';
  }
  /* Leerer Platz */
  if(!liste.length){
    return '<a class="slot leer" href="#/neu?art='+k+'">'+
      '<span class="ai">'+ic("plus",18)+'</span>'+
      '<span class="sb3"><span class="sn">'+esc(a.label)+'</span>'+
      '<span class="ss">'+(a.spiegel&&energieFehlt()?t("nicht geladen"):t("noch nichts hinterlegt"))+'</span></span>'+
      '<span class="srt"><span class="go">'+ic("right",18)+'</span></span></a>';
  }
  /* Gefüllt: ein Vertrag direkt, mehrere über die Art-Ansicht */
  var kosten=artMonatskosten(k),fr=artFrist(k);
  if(!fr&&liste.length===1&&vertragPhase(liste[0])==="kommend"){var fk=fristInfo(liste[0]);fr={level:fk.level,f:fk};}
  var ti=!fr&&liste.length===1?terminInfo(liste[0]):null;
  if(ti)fr={level:ti.level,f:{label:ti.label}};
  var ziel=liste.length===1?("#/vertrag?id="+liste[0].id):("#/art?k="+k);
  var kopf=liste.length===1?artZeile(liste[0],a):"";
  var untertitel=liste.length===1
    ?(fr?esc(fr.f.label):(kopf?"":esc(a.label)))
    :tn(liste.length,"{0} Vertrag","{0} Verträge");
  var fz=liste.length===1?fahrzeugZeile(liste[0])
        :liste.map(function(c){var f=fahrzeugVon(c);return f&&f.kz?kzHtml(f.kz):"";}).join("");
  if(fz)fz='<span class="ss fzss">'+fz+'</span>';
  return '<a class="slot" href="'+ziel+'">'+
    (liste.length===1?anbieterKachel(liste[0].anbieter,sym(a.icon)):'<span class="ai">'+sym(a.icon)+'</span>')+
    '<span class="sb3">'+kopf+'<span class="sn">'+esc(liste.length===1?(liste[0].anbieter||a.label):a.label)+'</span>'+
    fz+(untertitel?'<span class="ss">'+(fr?'<span class="dot '+fr.level+'"></span> ':"")+untertitel+'</span>':"")+'</span>'+
    '<span class="srt">'+slotKosten(kosten,liste)+
    '<span class="go">'+ic("right",18)+'</span></span></a>';
}

/* ================= Termine ================= */
/* Kennzeichen zuerst: es unterscheidet zwei Autos beim selben Versicherer und darf nicht abgeschnitten werden */
/* Steht als Name der Anbieter oder die Person, fehlt die Art – zweimal „Telekom“ oder dreimal derselbe Name wären sonst nicht zu unterscheiden */
function artFehltImNamen(c,a){var n=String(c.anbieter||"").trim().toLowerCase();return !!n&&n.indexOf(String(a.label).toLowerCase())<0;}
function artZeile(c,a){return artFehltImNamen(c,a)?'<span class="sart">'+esc(a.label)+'</span>':"";}
function terminTitel(c,a){var f=fahrzeugVon(c);return (f&&f.kz?f.kz+" · ":"")+(c.anbieter||a.label);}
/* Sammelt Kündigungsfristen und Pflichttermine der nächsten n Tage */
function naheTermine(tage){
  var raus=[];
  CONTRACTS.forEach(function(c){
    var a=artInfo(c.art||"sonstiges");
    /* Kündigungsfrist */
    if(c.status==="aktiv"){
      var f=fristInfo(c);
      if(f.days!=null&&f.days<=tage)
        raus.push({days:f.days,level:f.level,icon:a.icon,
                   titel:terminTitel(c,a),text:(artFehltImNamen(c,a)?a.label+" · ":"")+t("Letzter Kündigungstag")+" · "+fmtDate(f.lastDay)+angenommenZusatz(f.angenommen),
                   href:"#/vertrag?id="+c.id});
    }
    /* Pflichttermin aus den Zusatzfeldern */
    var td=imArchiv(c)?null:terminDatum(c,a);
    if(td){
      var d=daysUntil(td);
      if(d!=null&&d<=tage)
        raus.push({days:d,level:ampel(d),icon:a.icon,
                   titel:terminTitel(c,a),text:(artFehltImNamen(c,a)?a.label+" · ":"")+terminWas(c,a)+" · "+fmtDate(td),
                   href:"#/vertrag?id="+c.id});
    }
  });
  var briefe=preisBriefe().filter(function(x){return !x.at;}).map(function(x){
    var n=daysUntil(x.bis);
    return {days:n,level:ampel(n),icon:x.c?artInfo(x.c.art||"sonstiges").icon:"doc",titel:preisBriefTitel(x),text:preisBriefText(x),href:x.c?"#/vertrag?id="+x.c.id:null,dok:x.d.id};
  });
  raus=raus.concat(briefe,nkTermine(),atTermine()).filter(function(x){return x.days<=tage;});
  raus.sort(function(x,y){return x.days-y.days;});
  return raus;
}
function terminZeile(x){
  return (x.href?'<a class="trow" href="'+x.href+'">':'<button class="trow" type="button" data-a="d-open" data-id="'+esc(x.dok)+'">')+
    '<span class="dot '+x.level+'"></span>'+
    '<span class="tb"><span class="tn">'+esc(x.titel)+'</span><span class="tx">'+esc(x.text)+'</span></span>'+
    '<span class="tw '+(x.level==="red"?"red":(x.level==="amber"?"amber":""))+'">'+tageTxt(x.days)+'</span>'+
  (x.href?'</a>':'</button>');
}
function viewTermine(){
  var liste=naheTermine(3650);
  return zurueck("#/start",t("Start"))+seitenTitel(t("Fristen"))+
    (liste.length
      ?'<section class="card">'+liste.map(terminZeile).join("")+'</section>'
      :'<section class="card"><div class="empty"><div class="ei">'+ic("calendar",28)+'</div>'+
       '<h2>'+t("Keine Fristen")+'</h2><p>'+t("Sobald Verträge mit Fristen hinterlegt sind, erscheinen sie hier.")+'</p></div></section>');
}

/* ================= Kosten ================= */
function viewKosten(){
  var posten=kostenPosten();
  var ges=posten.reduce(function(s,p){return s+p.m;},0);
  var max=posten.length?posten[0].m:1;
  var offen=ohneBetrag(),ohne=[energieFehlt()?t("ohne Strom, Gas, Wasser"):"",offen.length?tn(offen.length,"{0} Vertrag ohne Betrag","{0} Verträge ohne Betrag"):""].filter(Boolean).join(" · ");
  if(ohne)ohne='<div class="ks">'+ohne+'</div>';
  return zurueck("#/start",t("Start"))+seitenTitel(t("Haushaltskosten"))+teilFehltHtml("energie")+
    '<div class="kpis"><div class="kpi"><div class="kl">'+t("Pro Monat")+'</div><div class="kv">'+eur0(ges)+'</div>'+ohne+'</div>'+
    '<div class="kpi"><div class="kl">'+t("Pro Jahr")+'</div><div class="kv">'+eur0(ges*12)+'</div>'+ohne+'</div></div>'+
    (posten.length
      ?'<section class="card">'+posten.map(function(p){
         return '<a class="krow" href="'+esc(p.href)+'"><span class="kl">'+sym(p.icon)+' '+esc(p.label)+'</span>'+
           '<span class="kbarw"><span class="kbar" style="width:'+Math.max(4,Math.round(p.m/max*100))+'%"></span></span>'+
           '<span class="kv">'+eur0(p.m)+'</span>'+ic("right",16)+'</a>';
       }).join("")+'</section>'
      :'<section class="card"><div class="empty"><div class="ei">'+ic("euro",28)+'</div>'+
       '<h2>'+t("Noch keine Kosten erfasst")+'</h2><p>'+t("Trage bei deinen Verträgen die Kosten ein, dann erscheint hier die Aufschlüsselung.")+'</p></div></section>')+
    (offen.length?'<div class="sect">'+t("Ohne Betrag")+'</div><section class="card vcard">'+offen.map(function(c){return lueckeZeile(betragLuecke(c));}).join("")+'</section>':"");
}

/* ================= Mehr (1.28.0): Haushalt · Einstellungen · App · Verwaltung · Konto =================
   Dokumente und Nebenkosten stehen in der Leiste (Dokumente), „Verschieben“ unter Häuser & Mitglieder.
   Sprache und Darstellung sind Zeilen mit eigenem Blatt wie die KI-Stufe. */
function viewMehr(){
  var thema=themeWahl(),th={auto:["halb","Automatisch"],light:["sun","Hell"],dark:["moon","Dunkel"]}[thema]||["halb","Automatisch"];
  return topBar()+seitenTitel(t("Mehr"))+'<div class="mehrw">'+
    '<div class="mgrp">'+t("Haushalt")+'</div>'+
    '<section class="card">'+
      mehrZeile("#/haushalte","users",t("Häuser & Mitglieder"),
        tn(HOUSEHOLDS.length,"{0} Haus","{0} Häuser")+(HH?' · '+tn(mitgliederZahl(HH.id),"{0} Mitglied","{0} Mitglieder")+' '+t("hier"):""))+
      mehrZeile("pers-verw","user",t("Personen"),PERSONS.length?tn(PERSONS.length,"{0} Person","{0} Personen"):(TEIL_FEHLT.personen?t("nicht geladen"):t("Noch keine Personen.")))+
      (CONTRACTS.length?mehrZeile("mappe-blatt","schild_person",t("Notfallmappe"),t("Verträge und Nummern als PDF")):"")+
      mehrZeile("#/papierkorb","trash",t("Papierkorb"),t("Gelöschtes der letzten 30 Tage"))+
    '</section>'+
    '<div class="mgrp">'+t("Einstellungen")+'</div>'+
    '<section class="card">'+
      mehrZeile("#/einrichten","tool",t("Vertragsarten"),tf("{0} von {1} angehakt",aktiveArten().length,Object.keys(ARTEN).length-1))+
      mehrZeile("alltrack-blatt","link",t("AllTrack-Verbindung"),esc(alltrackStatus()))+
      mehrZeile("ki-blatt","sparkles",t("KI"),esc(tf("Genauigkeit: {0}",t(KI_STUFEN[kiStufe()].name))))+
      mehrZeile("sprache-blatt","globe",t("Sprache"),esc(LANGS[curLang].label))+
      mehrZeile("darst-blatt",th[0],t("Darstellung"),t(th[1])+(dhAn()?" · "+t("Haus-Design"):""))+
    '</section>'+
    appMehrBlock()+
    (IST_SUPERADMIN||IST_APP_ADMIN||(HH&&ichAdmin(HH.id))?'<div class="mgrp">'+t("Verwaltung")+'</div><section class="card">'+
      (IST_SUPERADMIN?ztMehrEintrag():"")+
      (HH&&ichAdmin(HH.id)?mehrZeile("#/kikosten","euro",t("KI-Kosten"),t("Wer, wann, wie viel")):"")+
      (IST_APP_ADMIN?mehrZeile("#/logos","folder",t("Anbieter-Logos"),
        tn(LOGO_REG.length,"{0} Logo","{0} Logos")+(anbieterOhneLogo().length?' · '+tn(anbieterOhneLogo().length,"{0} Anbieter ohne Logo","{0} Anbieter ohne Logo"):"")):"")+
      '</section>':"")+
    '<div class="mgrp">'+t("Konto")+'</div>'+
    '<section class="card">'+
      '<p class="hint" style="margin:0 0 10px">'+tf("Angemeldet als {0}",esc(me?me.email:""))+'</p>'+
      mehrZeile("#/geraete","handy",t("Angemeldete Geräte"),GERAETE&&GERAETE.liste?esc(tn(GERAETE.liste.length,"{0} Gerät","{0} Geräte")):"")+
      '<button class="btn ghost full" data-a="logout" style="margin-top:10px">'+ic("logout")+' '+t("Abmelden")+'</button>'+
    '</section>'+
    '<p class="hint" style="text-align:center;margin-top:18px">All-Home '+APP_VERSION+'</p></div>';
}

/* ================= Angemeldete Geräte (1.33.0) =================
   Anmeldungen laufen bei Supabase Free nie ab. Hier sieht man jede eigene (auch aus AllTrack)
   und beendet sie einzeln oder alle anderen auf einmal. Nach 90 Tagen ohne Nutzung räumt die Datenbank selbst auf. */
var GERAETE=null;   /* {liste, fehler, laedt, am} */
window.addEventListener("hashchange",function(){if(GERAETE)GERAETE.am=0;});
async function ladeGeraete(){
  if(!GERAETE)GERAETE={liste:null,fehler:null};
  var g=GERAETE;g.laedt=true;
  try{
    var r=await sbPub.rpc("meine_sitzungen");
    if(r.error)throw r.error;
    g.liste=r.data||[];g.fehler=null;
  }catch(e){g.fehler=errMsg(e);if(!g.liste)g.liste=[];}
  g.am=Date.now();g.laedt=false;
  if(route().name==="geraete"||route().name==="mehr")render();
}
/* Aus der Browser-Kennung nur, was man zum Wiedererkennen braucht: Programm · System */
function geraetName(ua){
  ua=String(ua||"");
  if(!ua)return t("Unbekanntes Gerät");
  var sys=/iPhone/.test(ua)?"iPhone":/iPad/.test(ua)?"iPad":/Android/.test(ua)?"Android":/Windows/.test(ua)?"Windows":
    /Mac OS X|Macintosh/.test(ua)?"Mac":/CrOS/.test(ua)?"ChromeOS":/Linux/.test(ua)?"Linux":"";
  var prog=/; wv\)/.test(ua)?t("App"):/Edg\//.test(ua)?"Edge":/OPR\//.test(ua)?"Opera":/SamsungBrowser/.test(ua)?"Samsung Internet":
    /Firefox\//.test(ua)?"Firefox":/Chrome\//.test(ua)?"Chrome":/Safari\//.test(ua)?"Safari":"";
  return [prog,sys].filter(Boolean).join(" · ")||t("Unbekanntes Gerät");
}
function geraetSymbol(ua){return /iPhone|Android|iPad/.test(String(ua||""))?"handy":"globe";}
function viewGeraete(){
  var kopf=zurueck("#/mehr",t("Mehr"))+seitenTitel(t("Angemeldete Geräte"));
  if(!GERAETE||(!GERAETE.laedt&&Date.now()-(GERAETE.am||0)>10000))ladeGeraete();
  if(!GERAETE.liste)return kopf+LAEDT_KARTE;
  var l=GERAETE.liste,andere=l.filter(function(s){return !s.dieses;}).length;
  return kopf+
    (GERAETE.fehler?fehlerKarte(GERAETE.fehler):"")+
    '<section class="card"><div class="dlist">'+
      l.map(function(s){
        return '<div class="drow3"><span class="di">'+ic(geraetSymbol(s.geraet),18)+'</span>'+
          '<span class="db"><span class="dn">'+esc(geraetName(s.geraet))+(s.dieses?' <span class="pill">'+t("Dieses Gerät")+'</span>':"")+'</span>'+
          '<span class="dm"><span>'+esc(tf("Zuletzt {0}",datumZeit(s.zuletzt)))+'</span><span>'+esc(tf("seit {0}",fmtDate(tsTag(s.angelegt))))+'</span></span></span>'+
          (s.dieses?"":'<button class="btn ghost sm" type="button" data-a="geraet-weg" data-id="'+esc(s.id)+'">'+t("Abmelden")+'</button>')+
        '</div>';
      }).join("")+
    '</div></section>'+
    (andere>1?'<button class="btn ghost full" type="button" data-a="geraete-andere-weg" style="margin-top:12px">'+ic("logout")+' '+t("Alle anderen abmelden")+'</button>':"");
}
async function geraetAbmelden(id){
  var s=(GERAETE&&GERAETE.liste||[]).find(function(x){return x.id===id;});
  if(!s||s.dieses)return;
  var ok=await rueckfrage({titel:t("Gerät abmelden?"),text:geraetName(s.geraet),ja:t("Abmelden"),gefahr:true});
  if(!ok)return;
  var r=await sbPub.rpc("sitzung_beenden",{p_id:id});
  if(r.error){toast(errMsg(r.error),true);return;}
  GERAETE.liste=GERAETE.liste.filter(function(x){return x.id!==id;});
  render();toast(t("Gerät abgemeldet"),false,null,true);
  ladeGeraete();
}
async function andereGeraeteAbmelden(){
  var n=(GERAETE&&GERAETE.liste||[]).filter(function(x){return !x.dieses;}).length;
  if(!n)return;
  var ok=await rueckfrage({titel:t("Alle anderen abmelden?"),text:tn(n,"{0} Gerät muss sich neu anmelden.","{0} Geräte müssen sich neu anmelden."),ja:t("Abmelden"),gefahr:true});
  if(!ok)return;
  var r=await sbPub.rpc("andere_sitzungen_beenden");
  if(r.error){toast(errMsg(r.error),true);return;}
  GERAETE.liste=GERAETE.liste.filter(function(x){return x.dieses;});
  render();toast(tn(Number(r.data)||n,"{0} Gerät abgemeldet","{0} Geräte abgemeldet"),false,null,true);
  ladeGeraete();
}
/* Eine Zeile in Mehr: Ziel „#/…“ = Seite, sonst Aktion (Blatt). meta ist fertiges HTML. */
function mehrZeile(ziel,icon,label,meta){
  var seite=ziel.charAt(0)==="#";
  return (seite?'<a class="drow3" href="'+esc(ziel)+'">':'<button class="drow3" type="button" data-a="'+esc(ziel)+'">')+
    '<span class="di">'+ic(icon)+'</span>'+
    '<span class="db"><span class="dn">'+esc(label)+'</span>'+(meta?'<span class="dm"><span>'+meta+'</span></span>':"")+'</span>'+
    '<span class="go">'+ic("right",18)+'</span>'+(seite?'</a>':'</button>');
}
/* Sprache und Darstellung: Auswahl im Blatt wie bei der KI-Stufe, die Wahl gilt sofort */
function spracheBlatt(){
  openModal('<h2 class="mhead">'+t("Sprache")+'</h2>'+
    '<div class="mlist">'+Object.keys(LANGS).map(function(l){
      var an=curLang===l;
      return '<button class="setupcat'+(an?" on":"")+'" type="button" data-a="lang" data-l="'+l+'" aria-pressed="'+an+'">'+
        '<span class="mtext"><span class="hhw">'+esc(LANGS[l].label)+'</span></span>'+
        '<span class="ck">'+ic("check",18)+'</span></button>';
    }).join("")+'</div>'+
    '<p class="hint" style="margin:12px 4px 0">'+t("Gilt nur für dich – andere im Haushalt behalten ihre Sprache.")+'</p>'+
    blattZu());
}
function darstellungBlatt(){
  var akt=themeWahl();
  openModal('<h2 class="mhead">'+t("Darstellung")+'</h2>'+
    '<div class="mlist">'+[["auto","halb","Automatisch"],["light","sun","Hell"],["dark","moon","Dunkel"]].map(function(o){
      var an=akt===o[0];
      return '<button class="setupcat'+(an?" on":"")+'" type="button" data-a="theme-set" data-d="'+o[0]+'" aria-pressed="'+an+'">'+ic(o[1])+
        '<span style="flex:1"><span class="hhw">'+t(o[2])+'</span></span><span class="ck">'+ic("check",18)+'</span></button>';
    }).join("")+'</div>'+dhSchalterHtml()+
    blattZu());
}

/* ================= Formular-Bausteine ================= */
/* pflicht → dezentes Sternchen (Legende am Formularende) */
function fld(label,inner,pflicht){return '<label class="fld"><span>'+esc(label)+(pflicht?'<b class="pfl" aria-hidden="true">*</b>':"")+'</span>'+inner+'</label>';}
/* Zahlen als Textfeld mit Dezimal-Tastatur (wie AllTrack): type="number"
   verwirft „9,90" mit Komma stillschweigend – valNum() versteht beides. */
function inp(id,val,typ,extra){
  if(typ==="number"){
    var anzeige=(val==null||val==="")?"":String(val).replace(".",",");
    return '<input class="inp" id="'+id+'" type="text" inputmode="decimal" autocomplete="off" value="'+esc(anzeige)+'"'+(extra||"")+'>';
  }
  return '<input class="inp" id="'+id+'" type="'+(typ||"text")+'" value="'+esc(val==null?"":val)+'"'+(extra||"")+'>';
}
function sel(id,opts,cur){
  return '<select class="inp" id="'+id+'">'+opts.map(function(o){
    return '<option value="'+esc(o[0])+'"'+(String(o[0])===String(cur)?" selected":"")+'>'+esc(o[1])+'</option>';
  }).join("")+'</select>';
}
function val(id){var e=$("#"+id);return e?(e.value||"").trim():"";}
function valNum(id){return numOrNull(val(id));}
/* Steht in einem Zahlfeld Text, der keine Zahl ist? Dann nicht leer speichern,
   sondern das Feld zeigen. */
function zahlFehlt(ids){
  for(var i=0;i<ids.length;i++){
    var r=val(ids[i]);
    if(r&&numOrNull(r)==null){var e=$("#"+ids[i]);if(e){e.focus();e.classList.add("bad");}return true;}
  }
  return false;
}

/* ================= Eine Art mit mehreren Verträgen ================= */
function viewArt(k){
  var a=artInfo(k||"sonstiges"),liste=vertraegeDerArt(a.key);
  var sp=spiegelArt(a.key);
  if(sp){
    var e=energieInfo(sp);
    return zurueck("#/vertraege",t("Verträge"))+seitenTitel(a.label)+
      '<section class="card">'+
        '<div class="sug info"><span class="si">'+ic("link")+'</span><div class="sb2">'+
          '<div class="st">'+t("Wird in AllTrack geführt")+'</div>'+
          '<div class="sx">'+t("Tarife, Ablesungen und Jahresabrechnung liegen dort.")+'</div>'+
          '<div class="sa"><a class="btn" href="'+ALLTRACK_URL+'" data-a="alltrack-oeffnen">'+ic("link")+' '+t("In AllTrack öffnen")+'</a></div>'+
        '</div></div>'+
        (e?'<div class="kvl">'+
          kv(t("Anbieter"),esc(e.anbieter||"–"))+
          (e.abschlag!=null?kv(t("Abschlag"),eur(e.abschlag)+" / "+t("Monat")+(e.abschlagAb&&e.abschlagAb!==e.ab?" · "+tf("seit {0}",fmtDate(e.abschlagAb)):"")):"")+
          (e.arbeitspreisCt!=null?kv(t("Arbeitspreis"),num(e.arbeitspreisCt,3)+" ct"):"")+
          (e.grundpreisMon!=null?kv(t("Grundpreis"),eur(e.grundpreisMon)+" / "+t("Monat")):"")+
          (e.kundennummer?kv(t("Kundennummer"),esc(e.kundennummer)):"")+
          (e.ab?kv(t("Gültig ab"),fmtDate(e.ab)):"")+
          atLaufzeitKv(sp)+
        '</div>':'<p class="hint">'+t("In AllTrack ist für diese Art noch kein Tarif erfasst.")+'</p>')+
        (e?atKommendHtml(sp):"")+
      '</section>'+
      atAbrHtml(sp)+atDokHtml(sp)+
      (liste.length?'<div class="sect">'+t("Auch in All-Home erfasst")+'</div>'+
        '<p class="hint" style="margin:-4px 4px 10px">'+t("Zählt nicht zu den Kosten, solange AllTrack verbunden ist.")+'</p>'+
        '<div class="slots">'+liste.map(function(c){
          return vertragSlot(c,a,'<span class="ss">'+esc(fristInfo(c).label)+'</span>');
        }).join("")+'</div>':"")+
      '<div class="factions" style="margin-top:18px">'+
        '<button class="btn ghost" data-a="alltrack-blatt">'+ic("link")+' '+t("AllTrack-Verbindung")+'</button>'+
      '</div>';
  }
  return zurueck("#/vertraege",t("Verträge"))+seitenTitel(a.label)+
    (liste.length
      ?'<div class="slots">'+liste.map(function(c){
         var f=fristInfo(c),pn=personName(c.person_id);
         return vertragSlot(c,a,(fahrzeugVon(c)?'<span class="ss">'+fahrzeugZeile(c)+'</span>':"")+
           '<span class="ss"><span class="dot '+f.level+'"></span> '+esc(f.label)+(pn&&pn!==c.anbieter?' · '+esc(pn):"")+dokZahlTxt(c)+'</span>',true);
       }).join("")+'</div>'
      :'<section class="card"><div class="empty"><div class="ei">'+sym(a.icon)+'</div>'+
       '<h2>'+t("Noch nichts hinterlegt")+'</h2><p>'+t("Lade ein Dokument hoch oder trage den Vertrag von Hand ein.")+'</p></div></section>')+
    (function(){var n=vertraegeDerArt(a.key,true).filter(imArchiv).length;return n?'<a class="lnk" href="#/archiv?k='+a.key+'" style="display:inline-block;margin-top:12px">'+sym("kiste")+' '+tn(n,"{0} beendeter Vertrag im Archiv","{0} beendete Verträge im Archiv")+'</a>':"";})()+
    '<div class="factions" style="margin-top:18px">'+
      '<a class="btn" href="#/neu?art='+a.key+'">'+ic("plus")+' '+t("Hinzufügen")+'</a>'+
      '<button class="btn ghost" data-a="v-neu" data-k="'+a.key+'">'+ic("pencil")+' '+t("Von Hand eintragen")+'</button>'+
    '</div>';
}
function kv(k,v){return '<div class="kvr"><span class="kk">'+esc(k)+'</span><span class="kw">'+v+'</span></div>';}
/* Statt Kündigungsfrist: der Pflichttermin (Ausweis läuft ab, HU fällig …) */
function terminKarte(c){
  var ti=terminInfo(c);
  if(!ti)return c.art==="fuehrerschein"&&!imArchiv(c)?'<section class="card"><div style="display:flex;align-items:center;gap:10px"><span class="dot amber"></span>'+
    '<b style="font-size:var(--fs4)">'+t("Ausstellungsdatum fehlt")+'</b></div><p class="hint" style="margin:6px 0 0">'+t("Steht vorne in Feld 4a. Daraus ergibt sich die Umtauschfrist.")+'</p>'+
    '<button class="btn sm" data-a="v-edit" data-id="'+esc(c.id)+'" style="margin-top:12px">'+ic("pencil",16)+' '+t("Eintragen")+'</button></section>':"";
  return '<section class="card"><div style="display:flex;align-items:center;gap:10px"><span class="dot '+ti.level+'"></span>'+
    '<b style="font-size:var(--fs4)">'+esc(ti.label)+'</b></div><p class="hint" style="margin:6px 0 0">'+esc(ti.sub)+'</p></section>';
}

/* ================= Vertragsdetail ================= */
/* supabase-js wirft nicht, und eine fehlende Berechtigung trifft einfach keine Zeile: beides wird hier zum Fehler */
function geschrieben(r,sonst){
  if(r.error)throw r.error;
  if(!r.data||!r.data.length)throw new Error(sonst);
}
function dokById(id){return DOCS.find(function(d){return d.id===id;})||null;}
function vertragById(id){return CONTRACTS.find(function(c){return c.id===id;})||null;}
/* Wofür gilt ein Vertrag? Gleiche Art + gleicher Schlüssel = Vorgänger/Nachfolger.
   Fahrzeug (Kennzeichen/FIN), Zähler (MaLo/Zählernummer), sonst Arten, die es nur einmal gibt (Miete, Strom …) */
function objektSchluessel(c){
  var a=artInfo(c.art||"sonstiges"),d=c.details||{},f=fahrzeugVon(c);
  if(f&&f.kz)return "kz:"+String(f.kz).toUpperCase().replace(/[^A-Z0-9]/g,"");
  if(d.fin)return "fin:"+String(d.fin).toUpperCase().replace(/\s+/g,"");
  if(d.malo)return "malo:"+String(d.malo);
  if(d.zaehlernummer)return "zn:"+String(d.zaehlernummer).toUpperCase().replace(/\s+/g,"");
  var A=ARTEN[a.key]||{};
  return (A.einzig||A.spiegel)?"art":null;
}
function gleichesObjekt(x,c){
  if(x.id===c.id||(x.art||"sonstiges")!==(c.art||"sonstiges"))return false;
  var kx=objektSchluessel(x),kc=objektSchluessel(c);
  if(kx&&kc&&kx===kc)return true;
  /* Zähler gewechselt: bei Arten, die es nur einmal gibt, zählt die Art */
  var A=ARTEN[c.art]||{};return !!(A.einzig||A.spiegel)&&!!kx&&!!kc&&kx.indexOf("kz:")<0&&kc.indexOf("kz:")<0;
}
/* Nachfolger: späterer Beginn, nicht im Archiv. Vorgänger: früherer Beginn (auch im Archiv) */
function nachfolgerVon(c){
  return CONTRACTS.filter(function(x){return gleichesObjekt(x,c)&&!imArchiv(x)&&x.vertragsstart&&(!c.vertragsstart||x.vertragsstart>c.vertragsstart);})
    .sort(function(x,y){return x.vertragsstart<y.vertragsstart?-1:1;})[0]||null;
}
function vorgaengerVon(c){
  if(!c.vertragsstart)return null;
  return CONTRACTS.filter(function(x){return gleichesObjekt(x,c)&&(!x.vertragsstart||x.vertragsstart<c.vertragsstart);})
    .sort(function(x,y){return String(x.vertragsstart||"")>String(y.vertragsstart||"")?-1:1;})[0]||null;
}
function tagDavor(iso){var d=new Date(String(iso).slice(0,10)+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-1);return isoAusUTC(d);}
function statusText(c){
  var ph=vertragPhase(c);
  if(ph==="laufend")return sym("check")+" "+t("aktiv");
  if(ph==="kommend")return sym("clock")+" "+tf("beginnt am {0}",fmtDate(c.vertragsstart));
  if(ph==="gekuendigt")return sym("schere")+" "+(c.gekuendigt_zum?tf("gekündigt zum {0}",fmtDate(c.gekuendigt_zum)):t("gekündigt"));
  return sym("kiste")+" "+t("beendet")+" · "+t("Im Archiv");
}
/* Läuft der alte Vertrag noch, obwohl ein Nachfolger feststeht? Dann gleich passend als gekündigt markieren */
function abloeseKarte(c){
  if(vertragPhase(c)!=="laufend")return "";
  var n=nachfolgerVon(c);if(!n)return "";
  var zum=tagDavor(n.vertragsstart);
  return '<div class="sug warn" style="margin-bottom:12px"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
    '<div class="st">'+tf("Nachfolger: {0} ab {1}",esc(n.anbieter||artInfo(n.art).label),fmtDate(n.vertragsstart))+'</div>'+
    '<div class="sx">'+t("Dieser Vertrag ist noch nicht gekündigt.")+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="v-abloesen" data-id="'+c.id+'" data-k="'+n.id+'">'+ic("schere",16)+' '+tf("Zum {0} als gekündigt markieren",fmtDate(zum))+'</button></div></div></div>';
}
function vertragAbloesen(id,nid){
  var n=vertragById(nid);if(!n||!n.vertragsstart)return;
  return setzeStatus(id,"gekuendigt",tagDavor(n.vertragsstart));
}
/* Archiv: beendete Verträge, neueste zuerst; Dokumente bleiben daran */
function viewArchiv(){
  var k=route().params.k||"";if(!ARTEN[k])k="";   /* nur bekannte Arten */
  var l=CONTRACTS.filter(function(c){return imArchiv(c)&&(!k||(c.art||"sonstiges")===k);})
    .sort(function(x,y){return String(y.gekuendigt_zum||y.updated_at||"").localeCompare(String(x.gekuendigt_zum||x.updated_at||""));});
  var kopf=zurueck(k?"#/art?k="+k:"#/vertraege",k?artInfo(k).label:t("Verträge"))+seitenTitel(t("Archiv"));
  if(!l.length)return kopf+'<section class="card"><div class="empty"><div class="ei">'+sym("kiste")+'</div><h2>'+t("Noch nichts im Archiv")+'</h2></div></section>';
  return kopf+'<div class="slots">'+l.map(function(c){
    var a=artInfo(c.art||"sonstiges");
    return vertragSlot(c,a,(fahrzeugVon(c)?'<span class="ss">'+fahrzeugZeile(c)+'</span>':"")+
      '<span class="ss">'+esc(a.label)+' · '+esc(fristInfo(c).label)+dokZahlTxt(c)+'</span>');
  }).join("")+'</div>';
}
function vertragFehlt(){return zurueck("#/vertraege",t("Verträge"))+'<section class="card"><p class="hint">'+t("Vertrag nicht gefunden.")+'</p></section>';}
function viewVertrag(id){
  var c=vertragById(id);
  if(!c)return vertragFehlt();
  var a=artInfo(c.art||"sonstiges"),f=fristInfo(c);
  var mk=monatsBetrag(c);
  var neuesRecht=neuesRechtGilt(c)&&!!c.vertragsstart&&(c.verlaengerung_monate==null||numOrNull(c.verlaengerung_monate)>1);
  var det=c.details||{};
  var zusatz=artFelder(a.key).map(function(fd){
    var v=det[fd.k];
    if(v==null||v==="")return "";
    return kv(fd.l,fd.t==="date"?fmtDate(v):(fd.t==="eur"?eur(v):(fd.t==="num"&&numOrNull(v)!=null?num(numOrNull(v),3):esc(String(v)))));
  }).join("");
  var doks=DOCS.filter(function(d){return d.contract_id===c.id;});
  var plan=ergaenzungPlan(c,doks.map(function(d){return d.id;}));
  return kopfLeiste(zurueck("#/vertraege",t("Verträge")),kopfKnopf("v-edit",c.id,"pencil",t("Bearbeiten"))+kopfKnopf("v-menue",c.id,"more",t("Weitere Aktionen"),true))+
    '<div class="top vkopf" style="margin-bottom:12px"><div class="vk">'+anbieterKachel(c.anbieter,sym(a.icon),"hhi",28)+'<div style="min-width:0">'+
      '<div class="greet">'+esc(a.label)+'</div>'+
      '<h1 class="hh'+(String(c.anbieter||a.label).length>40?" lang":"")+'">'+esc(c.anbieter||a.label)+'</h1>'+
      (fahrzeugVon(c)?'<div class="vfzg">'+fahrzeugZeile(c,true)+'</div>':"")+
      (c.produkt?'<div class="greet">'+esc(c.produkt)+'</div>':"")+
    '</div></div></div>'+
    /* 1.28.0: am Rechner zweispaltig – links Angaben, rechts Frist und Dokumente; am Handy Reihenfolge wie bisher */
    '<div class="vspalten"><div class="vfrist"><div class="sect vleer" aria-hidden="true">&nbsp;</div>'+
    abloeseKarte(c)+
    /* Frist bzw. Pflichttermin */
    (!hatFristen(a.key)?terminKarte(c):'<section class="card">'+
      '<div style="display:flex;align-items:center;gap:10px"><span class="dot '+f.level+'"></span>'+
        '<b style="font-size:var(--fs4)">'+esc(f.label)+'</b></div>'+
      (f.sub?'<p class="hint" style="margin:6px 0 0">'+esc(f.sub)+'</p>':"")+
      (f.kind==="unbekannt"?'<button class="btn sm" data-a="v-laufzeit" data-id="'+c.id+'" style="margin-top:12px">'+ic("pencil",16)+' '+t("Laufzeit ergänzen")+'</button>':"")+
      (neuesRecht&&f.kind!=="flex"?'<div class="sug info" style="margin-top:12px"><span class="si">'+ic("info")+'</span><div class="sb2">'+
        '<div class="st">'+t("Neues Recht")+'</div><div class="sx">'+t("Nach der Mindestlaufzeit jederzeit mit höchstens 1 Monat Frist kündbar – das ist hier schon eingerechnet.")+'</div>'+
      '</div></div>':"")+
      (f.lastDay?'<div class="factions" style="margin-top:12px"><button class="btn ghost" data-a="ics" data-id="'+c.id+'">'+ic("calendar")+' '+t("Frist in den Kalender")+'</button></div>':"")+
    '</section>')+'</div>'+
    /* Angaben */
    '<div class="vang"><div class="sect">'+t("Angaben")+'</div>'+betragHinweisKarte(c)+
    (plan.zeilen.length?'<div class="sug info"><span class="si">'+ic("doc")+'</span><div class="sb2">'+
      '<div class="st">'+tn(plan.zeilen.length,"{0} Angabe aus den Dokumenten","{0} Angaben aus den Dokumenten")+'</div>'+
      '<div class="sx">'+esc(plan.zeilen.map(function(z){return z.label+": "+z.neu;}).join(" · "))+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="v-ergaenzen" data-id="'+c.id+'">'+t("Ergänzen")+'</button></div></div></div>':"")+
    vertragPersonHtml(c)+
    '<section class="card"><div class="kvl">'+
      (c.person_id&&personById(c.person_id)&&personSchluessel(personName(c.person_id))!==personSchluessel(det.inhaber)?kv(t("Person"),esc(personName(c.person_id))):"")+
      (c.kosten!=null?kv(t(artProfil(a.key).kl).replace(/\s*\(€\)$/,""),betragJe(c.kosten,c.kosten_intervall)+(mk&&c.kosten_intervall!=="monatlich"?" ("+eur(mk)+" / "+t("Monat")+")":"")):"")+
      (c.kundennummer?kv(t("Kundennummer"),esc(c.kundennummer)):"")+
      (c.vertragsnummer?kv(t(artProfil(a.key).vn),esc(c.vertragsnummer)):"")+
      (c.vertragsstart?kv(t("Vertragsbeginn"),fmtDate(c.vertragsstart)):"")+
      (c.mindestlaufzeit_monate!=null?kv(t("Mindestlaufzeit"),c.mindestlaufzeit_monate===0?t("keine"):tn(c.mindestlaufzeit_monate,"{0} Monat","{0} Monate")):"")+
      (c.kuendigungsfrist_monate!=null?kv(t("Kündigungsfrist"),fristTxt(c.kuendigungsfrist_monate)):"")+
      (c.verlaengerung_monate!=null?kv(t("Verlängerung"),c.verlaengerung_monate<=1?t("monatlich"):tf("um {0} Monate",c.verlaengerung_monate)):"")+
      (kuendbarZum(c)?kv(t("Kündbar zum"),esc(kuendbarZumText(c))):"")+
      zusatz+
      kv(t("Status"),statusText(c))+
      (function(){var n=nachfolgerVon(c),v=vorgaengerVon(c);
        return (n?kv(t("Nachfolger"),'<a class="lnk" href="#/vertrag?id='+n.id+'">'+esc(n.anbieter||artInfo(n.art).label)+'</a> · '+tf("ab {0}",fmtDate(n.vertragsstart))):"")+
               (v?kv(t("Ersetzt"),'<a class="lnk" href="#/vertrag?id='+v.id+'">'+esc(v.anbieter||artInfo(v.art).label)+'</a>'):"");})()+
      (c.notizen?'<div class="kvr notiz"><span class="kk">'+esc(t("Notizen"))+'</span><span class="kw">'+esc(c.notizen)+'</span></div>':"")+
    '</div></section>'+
    preisVerlaufHtml(c)+
    nkVertragKarte(c)+'</div>'+
    /* Dokumente */
    '<div class="vdok"><div class="sect">'+t("Dokumente")+'</div>'+
    '<section class="card">'+dokListe(c)+
      '<button class="btn line full dhinzu" type="button" data-a="dok-hinzu" data-vertrag="'+c.id+'">'+ic("plus")+' '+t("Dokument hinzufügen")+'</button>'+
    '</section></div></div>';
}

/* ================= Kopf mit Stift und ⋯ (1.27.0) =================
   Eine Hauptaktion je Ansicht. Bearbeiten ist der Stift oben rechts, Seltenes steht im ⋯-Menü,
   Löschen zuletzt, rot und abgesetzt. */
function kopfLeiste(links,knoepfe){return '<div class="kleiste">'+links+'<div class="kkn">'+knoepfe+'</div></div>';}
function kopfKnopf(a,id,icon,label,menue){
  return '<button class="ibtn kknopf" type="button" data-a="'+a+'" data-id="'+esc(id)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'"'+
    (menue?' aria-haspopup="dialog"':"")+'>'+ic(icon)+'</button>';
}
function menueOpt(a,id,icon,label,rot){
  return '<button class="opt'+(rot?" rot":"")+'" type="button" data-a="'+a+'" data-id="'+esc(id)+'">'+ic(icon)+' '+esc(label)+'</button>';
}
function menueZeigen(titel,optionen,gefaehrlich){
  openModal('<h2 class="mhead">'+esc(titel)+'</h2>'+
    '<div class="menue">'+optionen+(gefaehrlich?'<div class="mtrenn" role="separator"></div>'+gefaehrlich:"")+'</div>'+
    blattZu());
}
function vertragMenue(id){
  var c=vertragById(id);if(!c)return;
  menueZeigen(c.anbieter||artInfo(c.art).label,
    menueOpt("v-edit",c.id,"pencil",t("Bearbeiten"))+
    (c.status==="aktiv"?menueOpt("v-kuendigen",c.id,"schere",t("Als gekündigt markieren"))
                       :menueOpt("v-aktiv",c.id,"rueck",t("Wieder als aktiv markieren")))+
    (HOUSEHOLDS.length>1&&HH&&ichAdmin(HH.id)?menueOpt("uz-vertrag",c.id,"house",t("In anderen Haushalt verschieben")):""),
    menueOpt("v-del",c.id,"trash",t("Löschen"),true));
}
function medMenue(id){
  var d=dokById(id);if(!d)return;
  menueZeigen(aiVal(d,"titel")||d.arzt||medTypInfo(d.med_typ).label,
    menueOpt("med-edit",d.id,"pencil",t("Bearbeiten"))+
    menueOpt("med-tovertrag",d.id,"rueck",t("Kein Arztdokument")),
    menueOpt("d-del",d.id,"trash",t("Löschen"),true));
}
/* ================= Neu-Fluss (1.29.0) =================
   ＋ öffnet ein Blatt mit drei Wegen: Scannen (hervorgehoben) · Datei auswählen · Von Hand eintragen.
   Dieselben Wege stehen auf #/neu und – ohne „Von Hand“ – unter „Dokument hinzufügen“ am Vertrag.
   Die Genauigkeit gilt je Person (Mehr › Einstellungen › KI). Die Zeile „Genauigkeit: … ›“ ändert sie nur für
   diesen Vorgang: Die Wahl steht als data-stufe an den Weg-Knöpfen und ist mit dem Schließen vergessen. */
function neuBlatt(){
  openModal('<h2 class="mhead">'+t("Neu hinzufügen")+'</h2>'+neuWege({hand:true})+
    blattZu());
}
/* Ein Knopf „Dokument hinzufügen“ am Vertrag, die Wahl folgt im Blatt */
function dokHinzuBlatt(cid){
  var c=vertragById(cid);if(!c)return;
  openModal('<h2 class="mhead">'+t("Dokument hinzufügen")+'</h2>'+
    '<p class="hint" style="margin:0 0 12px">'+esc(c.anbieter||artInfo(c.art).label)+'</p>'+
    neuWege({vertrag:c.id})+
    blattZu());
}
/* z: {vertrag, art, hand, stufe} · offen: die drei Stufen stehen zur Wahl */
function neuWege(z,offen){
  z=z||{};
  var std=kiStufe(),st=KI_STUFEN[z.stufe]?z.stufe:std,anders=st!==std;
  var ziel=(z.vertrag?' data-vertrag="'+esc(z.vertrag)+'"':"")+(z.art?' data-art="'+esc(z.art)+'"':"");
  var mit=ziel+(anders?' data-stufe="'+st+'"':"");
  function weg(a,extra,haupt,icon,titel,sub){
    return '<button class="weg'+(haupt?" weg1":"")+'" type="button" data-a="'+a+'"'+extra+'><span class="wegi">'+ic(icon,22)+'</span>'+
      '<span class="wegt"><b>'+esc(titel)+'</b><small>'+esc(sub)+'</small></span></button>';
  }
  return '<div class="nwege"'+ziel+(z.hand?' data-hand="1"':"")+' data-stufe="'+st+'">'+
    '<div class="wege">'+
      weg("scan",mit,true,"camera",t("Scannen"),t("Mehrere Seiten · PDF oder JPG"))+
      weg("datei-waehlen",mit,false,"folder",t("Datei auswählen"),t("PDF oder Fotos · mehrere möglich"))+
      (z.hand?weg("v-neu",' data-k="'+esc(z.art||"")+'"',false,"pencil",t("Von Hand eintragen"),t("Vertrag ohne Dokument")):"")+
    '</div>'+
    '<button class="kizeile" type="button" data-a="ki-einmal" aria-expanded="'+(offen?"true":"false")+'">'+ic("sparkles",16)+
      '<span>'+esc(t("Genauigkeit"))+': <b>'+esc(t(KI_STUFEN[st].name))+'</b>'+(anders?' · '+esc(t("nur diesmal")):"")+'</span>'+ic("right",16)+'</button>'+
    (offen?'<div class="kiw" role="radiogroup" aria-label="'+esc(t("Genauigkeit"))+'">'+Object.keys(KI_STUFEN).map(function(k){
        var on=k===st;
        return '<button class="kib'+(on?" on":"")+'" type="button" role="radio" aria-checked="'+on+'" data-a="ki-einmal-set" data-v="'+k+'"><b>'+esc(t(KI_STUFEN[k].name))+'</b></button>';
      }).join("")+'</div><p class="hint kih">'+esc(t(KI_STUFEN[st].sub))+'</p>':"")+
  '</div>';
}
/* Genauigkeit auf- und zuklappen bzw. für diesmal wählen: nur der Wege-Block wird neu gezeichnet */
function neuWegeNeu(b,stufe,offen){
  var box=b.closest(".nwege");if(!box)return;
  var z={vertrag:box.dataset.vertrag||null,art:box.dataset.art||null,hand:box.dataset.hand==="1",stufe:stufe||box.dataset.stufe||null};
  var huelle=document.createElement("div");huelle.innerHTML=neuWege(z,offen);
  var neu=huelle.firstChild;box.replaceWith(neu);
  var f=neu.querySelector(offen?".kib.on":".kizeile");
  if(f){try{f.focus({preventScroll:true});}catch(e){}}
}
/* Welche Stufe ein Vorgang nutzt: die Wahl für diesmal, sonst der Standard der Person */
function kiStufeVon(z){var v=z&&z.stufe;return KI_STUFEN[v]?v:kiStufe();}
/* „Neu lesen“ (1.29.0): eine Stufe genauer als der Standard oder noch einmal mit dem Standard.
   Steht der Standard schon auf „Maximal“, liest der Knopf gleich. */
function neuLesenBlatt(id,b){
  var d=dokById(id);if(!d)return;
  var std=kiStufe(),k=Object.keys(KI_STUFEN),hoeher=k[k.indexOf(std)+1];
  if(!hoeher){laeuft(b,analyseNachholen(id,std,b));return;}
  function weg(v,haupt,icon,titel){
    return '<button class="weg'+(haupt?" weg1":"")+'" type="button" data-a="d-relesen" data-id="'+esc(d.id)+'" data-v="'+v+'"><span class="wegi">'+ic(icon,22)+'</span>'+
      '<span class="wegt"><b>'+esc(titel)+'</b><small>'+esc(tf("Genauigkeit: {0}",t(KI_STUFEN[v].name)))+'</small></span></button>';
  }
  openModal('<h2 class="mhead">'+t("Neu lesen")+'</h2>'+
    '<p class="hint" style="margin:0 0 12px">'+esc(docTitel(d))+'</p>'+
    '<div class="wege">'+weg(hoeher,true,"sparkles",t("Genauer lesen"))+weg(std,false,"refresh",t("Noch einmal lesen"))+'</div>'+
    '<div class="factions"><button class="btn ghost full" type="button" data-a="d-open" data-id="'+esc(d.id)+'">'+t("Abbrechen")+'</button></div>');
}

/* ================= Vertragsformular ================= */
var FORM=null;   /* {art, id, prefill} – offenes Formular */
/* Felder, die nebeneinander stehen (erstes Feld → Partner) */
/* Felder, die nebeneinander stehen; bei mehreren Kandidaten zählt der erste, den die Art hat */
var FELD_PAARE={marke:"modell",hsn:"tsn",sf_klasse:"sf_prozent",zaehlernummer:["malo","jahresverbrauch"],rufnummer:"datenvolumen"};
/* Eingaben, die als Großbuchstaben gespeichert werden */
var FELD_GROSS={kennzeichen:1,fin:1,hsn:1,tsn:1};
/* MaLo-ID (Marktlokation): 11 Ziffern, die letzte ist die Prüfziffer.
   BDEW: Ziffern an ungeraden Stellen + 2 × Ziffern an geraden Stellen, Prüfziffer = Rest bis zum nächsten Zehner. */
function maloOk(z){
  if(!/^\d{11}$/.test(z))return false;
  var a=0,b=0;for(var i=0;i<10;i++){if(i%2===0)a+=+z[i];else b+=+z[i];}
  return (10-(a+2*b)%10)%10===+z[10];
}
function maloNorm(s){var z=String(s==null?"":s).replace(/[\s.\-\/]/g,"");return maloOk(z)?z:null;}
var FELD_PLATZ={malo:"41373559241",kennzeichen:"FB-AB 1234",marke:"Volkswagen",modell:"Golf",fin:"WVWZZZ1KZ6W000000",hsn:"0603",tsn:"BJH"};
/* Art-Auswahl, nach Gruppen geordnet; leer = „bitte wählen“ */
function artAuswahl(akt){
  return '<select class="inp" id="f_art" required>'+
    '<option value=""'+(akt?"":" selected")+'>'+t("Bitte wählen …")+'</option>'+
    GRUPPEN.map(function(g){
      return '<optgroup label="'+esc(t(g.label))+'">'+artenDerGruppe(g.k).map(function(k){
        var a=artInfo(k);
        return '<option value="'+k+'"'+(k===akt?" selected":"")+'>'+esc(a.label)+'</option>';
      }).join("")+'</optgroup>';
    }).join("")+
    '<option value="sonstiges"'+(akt==="sonstiges"?" selected":"")+'>'+t("Sonstiges")+'</option>'+
  '</select>';
}
/* „Kündbar zum“ aus dem Formular: "", "jahresende", ISO-Datum – oder "eigen", solange das Datum fehlt */
function kuendbarAusFormular(){var k=val("f_kz");return k==="eigen"?(isoOderNull(val("f_kzd"))||"eigen"):k;}
/* Was steht gerade im Formular? (damit ein Wechsel der Art nichts verliert) */
function formularEntwurf(){
  var e={details:{}};
  ["anbieter","produkt","kundennummer","vertragsnummer","notizen"].forEach(function(k){var el=$("#f_"+k);if(el)e[k]=el.value;});
  var fp=$("#f_person");if(fp)e.person_id=fp.value;
  [["kosten","f_kosten"],["vertragsstart","f_start"],["mindestlaufzeit_monate","f_ml"],["kuendigungsfrist_monate","f_kf"],
   ["verlaengerung_monate","f_vl"],["kosten_intervall","f_iv"]].forEach(function(p){var el=$("#"+p[1]);if(el)e[p[0]]=el.value;});
  document.querySelectorAll('[id^="f_d_"]').forEach(function(el){if(el.value!=="")e.details[el.id.slice(4)]=el.value;});
  if($("#f_kz"))e.details.kuendbar_zum=kuendbarAusFormular();
  return e;
}
function artWechseln(neu){
  if(!FORM)return;
  FORM.entwurf=formularEntwurf();
  /* bisherige Details behalten, die neue Art zeigt davon, was sie kennt */
  var alt=(FORM.id&&vertragById(FORM.id)&&vertragById(FORM.id).details)||(FORM.prefill&&FORM.prefill.details)||{};
  FORM.entwurf.details=Object.assign({},alt,FORM.entwurf.details);
  FORM.art=neu;
  /* neue Formulare: die Art steht in der Adresse, damit Neuladen dieselbe Art zeigt */
  if(!FORM.id)try{history.replaceState(null,"","#/formular?art="+encodeURIComponent(neu));}catch(e){}
  FORM.neu=true;render();
  var fa=$("#f_art");if(fa)try{fa.focus({preventScroll:true});}catch(e){}
}
function vertragFormular(){
  if(!FORM)return "";
  var a=artInfo(FORM.art||"sonstiges"),c=FORM.id?vertragById(FORM.id):null;
  var p=FORM.prefill||{},en=FORM.entwurf||null;
  function v(spalte,extK){
    if(en&&en[spalte]!=null)return en[spalte];
    if(c&&c[spalte]!=null)return c[spalte];
    var pk=extK||spalte;
    return p[pk]!=null?p[pk]:"";
  }
  var det=(en&&en.details)||(c&&c.details)||p.details||{};
  var kz=String(det.kuendbar_zum||"");
  var ivOpts=Object.keys(INTERVALL_LABEL).map(function(k){return [k,ivLabel(k)];});
  var felder=FORM.art?artFelder(a.key):[],genutzt={};
  var pr=artProfil(FORM.art?a.key:"sonstiges"),g=function(f){return pr.felder.indexOf(f)>=0;};
  var KONV={ml:"0 = keine",kf:"0,5 = 2 Wochen",vl:"1 = monatlich"};
  function ph(f){return ' placeholder="'+esc(pr.typ&&pr.typ[f]!=null?tf("üblich {0}",String(pr.typ[f]).replace(".",",")):t(KONV[f]))+'"';}
  function feldHtml(fd){
    var typ=fd.t==="date"?"date":((fd.t==="eur"||fd.t==="num")?"number":"text");
    var extra=(FELD_GROSS[fd.k]?' class="inp gross" autocapitalize="characters" spellcheck="false"':"")+
              (FELD_PLATZ[fd.k]?' placeholder="'+esc(FELD_PLATZ[fd.k])+'"':"")+(fd.k==="fin"?' maxlength="17"':"")+
              (fd.k==="malo"?' inputmode="numeric" autocomplete="off" spellcheck="false"':"");
    var html=inp("f_d_"+fd.k,det[fd.k]==null?"":det[fd.k],typ,extra);
    if(FELD_GROSS[fd.k])html=html.replace('<input class="inp" ','<input ');
    return fld(fd.l,html,pr.pf.indexOf(fd.k)>=0);
  }
  var zusatz=felder.map(function(fd){
    if(genutzt[fd.k])return "";
    var pf=null;[].concat(FELD_PAARE[fd.k]||[]).some(function(p){pf=felder.find(function(x){return x.k===p&&!genutzt[x.k];})||null;return !!pf;});
    if(pf){genutzt[pf.k]=1;return '<div class="two">'+feldHtml(fd)+feldHtml(pf)+'</div>';}
    return feldHtml(fd);
  }).join("");
  var titel=c?t("Vertrag bearbeiten"):(FORM.art?a.label:t("Vertrag eintragen"));
  /* Seite (1.31.0): Abschnitte als Karten, Speichern und Abbrechen kleben unten */
  function karte(k,inhalt){return inhalt?'<section class="card fkarte"><h2 class="fkt">'+esc(k)+'</h2>'+inhalt+'</section>':"";}
  var laufzeit=(g("beginn")?fld(t("Vertragsbeginn"),inp("f_start",v("vertragsstart","vertragsstart"),"date")):"")+
    (g("ml")||g("kf")?'<div class="two">'+
      (g("ml")?fld(t("Mindestlaufzeit (Monate)"),inp("f_ml",v("mindestlaufzeit_monate","mindestlaufzeitMonate"),"number",ph("ml"))):"")+
      (g("kf")?fld(t("Kündigungsfrist (Monate)"),inp("f_kf",v("kuendigungsfrist_monate","kuendigungsfristMonate"),"number",ph("kf"))):"")+
    '</div>':"")+
    (g("vl")?fld(t("Verlängerung (Monate)"),inp("f_vl",v("verlaengerung_monate","verlaengerungMonate"),"number",ph("vl")))+
      (hatKuendbarZum(FORM.art)?fld(t("Kündbar zum"),sel("f_kz",[["",t("Ende des Vertragsjahres")],["jahresende",t("Jahresende (31.12.)")],["eigen",t("Eigenes Datum")]],kz&&kz!=="jahresende"?"eigen":(kz||"")))+
        '<div id="kzTag"'+(kz&&kz!=="jahresende"?"":" hidden")+'>'+fld(t("Datum"),inp("f_kzd",isoOderNull(kz)||"","date"))+'</div>':""):"");
  return '<button class="back" type="button" data-a="form-abbrechen">'+ic("arrow")+' '+esc(c?(c.anbieter||artInfo(c.art||"sonstiges").label):t("Verträge"))+'</button>'+
    seitenTitel(titel)+
    '<form id="vForm" class="vseite" data-lang="'+curLang+'" novalidate>'+
    karte(t("Vertrag"),
      fld(t("Vertragsart"),artAuswahl(FORM.art||""),true)+
      (PERSONS.length?fld(t("Person"),sel("f_person",[["",t("keine")]].concat(PERSONS.map(function(x){return [x.id,x.name];})),
        (en&&en.person_id!=null)?en.person_id:((c&&c.person_id)||p._person||((personZuName(det.inhaber)||{}).id)||""))):"")+
      (a.kein_anbieter?"":fld(t(pr.al),inp("f_anbieter",v("anbieter"),"text",' list="anbListe"'),true)+
        '<datalist id="anbListe">'+anbieterListe()+'</datalist>')+
      /* Dinge und Ausweise: die Zusatzfelder SIND der Inhalt – gleich oben */
      (!pr.felder.length&&zusatz?zusatz:"")+
      (g("produkt")?fld(t("Tarif / Produkt"),inp("f_produkt",v("produkt"))):"")+
      (g("kundennummer")||g("vertragsnummer")?'<div class="two">'+
        (g("kundennummer")?fld(t("Kundennummer"),inp("f_kundennummer",v("kundennummer"))):"")+
        (g("vertragsnummer")?fld(t(pr.vn),inp("f_vertragsnummer",v("vertragsnummer"))):"")+
      '</div>':""))+
    (g("kosten")?karte(t("Kosten"),'<div class="two">'+
      fld(t(pr.kl),inp("f_kosten",centFeld(v("kosten")),"number"))+
      fld(t("Zahlungsintervall"),sel("f_iv",ivOpts,(en&&en.kosten_intervall)||(c&&c.kosten_intervall)||p.kostenIntervall||pr.iv))+
    '</div>'+(c&&c.kosten!=null?'<div id="pvBox" class="two" hidden>'+
      fld(t("Änderung"),sel("f_pw",[["neu",t("Neuer Preis")],["korrektur",t("Korrektur")]],"neu"))+
      '<div id="pvAb">'+fld(t("Gilt ab"),inp("f_pab",todayISO(),"date"))+'</div></div>':"")):"")+
    karte(t(g("ml")?"Laufzeit & Kündigung":"Laufzeit"),laufzeit)+
    (pr.felder.length&&zusatz?karte(t("Zusätzliche Angaben"),zusatz):"")+
    karte(t("Notizen"),'<textarea class="inp" id="f_notizen" aria-label="'+esc(t("Notizen"))+'" rows="'+Math.min(12,Math.max(2,String(v("notizen")||"").split("\n").length+1))+'">'+esc(v("notizen"))+'</textarea>')+
    '<div id="fVorschau" class="sug info" hidden><span class="si">'+ic("clock")+'</span><div class="sb2"><div class="sx" id="fVorschauTxt"></div></div></div>'+
    '<p class="pfl-leg"><b class="pfl">*</b> '+t("Pflichtangabe")+'</p>'+
    '<div class="formfuss">'+
      '<button class="btn lg" type="submit">'+ic("check")+' '+t("Speichern")+'</button>'+
      '<button class="btn ghost" type="button" data-a="form-abbrechen">'+t("Abbrechen")+'</button>'+
    '</div></form>';
}
function anbieterListe(){
  var gesehen={};
  return CONTRACTS.map(function(c){return (c.anbieter||"").trim();})
    .filter(function(x){if(!x||gesehen[x.toLowerCase()])return false;gesehen[x.toLowerCase()]=1;return true;})
    .map(function(x){return '<option value="'+esc(x)+'">';}).join("");
}
/* Vertragsformular als eigene Seite (1.31.0): #/formular?id=… bearbeitet, #/formular?art=… legt neu an.
   FORM hält Art, Vorbelegung und Entwurf; nach Neuladen fehlt es und kommt aus der Adresse (ohne Vorbelegung).
   fokus="laufzeit" springt nach dem Zeichnen zum ersten leeren Fristfeld. */
function oeffneForm(art,id,prefill,fokus){
  FORM={art:art||"",id:id||null,prefill:prefill||null,entwurf:null,neu:true,fokus:fokus||null};
  closeModal(true);
  go(id?"#/formular?id="+encodeURIComponent(id):"#/formular"+(art?"?art="+encodeURIComponent(art):""));
}
function formularPasst(p){
  if(!FORM)return false;
  if(p.id)return FORM.id===p.id;
  return !FORM.id&&(FORM.art||"")===(p.art||"");
}
function viewFormular(p){
  if(!formularPasst(p)){
    var c=p.id?vertragById(p.id):null;
    if(p.id&&!c)return vertragFehlt();
    /* Art aus der Adresse nur, wenn es sie wirklich gibt (eigener Schlüssel – „constructor“ zählt nicht) */
    var k=c?(c.art||"sonstiges"):String(p.art||"");
    FORM={art:(Object.prototype.hasOwnProperty.call(ARTEN,k)||k==="sonstiges")?k:"",id:c?c.id:null,prefill:null,entwurf:null,neu:false,fokus:null};
  }
  FORM.neu=false;
  return vertragFormular();
}
function formularBereit(){
  formVorschau();
  if(FORM&&FORM.fokus==="laufzeit"){FORM.fokus=null;laufzeitZeigen();}
}
/* Gleiche Seite? Name und id zählen, weitere Angaben (von=…) nicht */
function gleicheSeite(a,b){
  function teile(h){var q=String(h||"").replace(/^#\/?/,"").split("?"),id="";
    (q[1]||"").split("&").forEach(function(kv){if(kv.indexOf("id=")===0)id=urlTeil(kv.slice(3));});return (q[0]||"start")+"|"+id;}
  return teile(a)===teile(b);
}
/* Formular verlassen: zurück, wenn die Seite davor das Ziel ist (oder keins genannt), sonst die Formularseite im Verlauf
   ersetzen – „Zurück“ führt danach nicht wieder ins Formular */
function formularVerlassen(ziel){
  var c=FORM&&FORM.id?vertragById(FORM.id):null;
  FORM=null;
  if(route().name!=="formular"){if(ziel)go(ziel);return;}
  var vorher=WEG_STAPEL.length?WEG_STAPEL[WEG_STAPEL.length-1]:null;
  if(vorher!==null&&(!ziel||gleicheSeite(vorher,ziel))){history.back();return;}
  WEG_ERSETZT=true;
  location.replace(ziel||(c?"#/vertrag?id="+encodeURIComponent(c.id):"#/vertraege"));
}
/* „Laufzeit ergänzen“ (1.24.0): das Formular gleich beim ersten leeren Fristfeld zeigen – Beginn, Mindestlaufzeit, Kündigungsfrist */
function laufzeitZeigen(){
  setTimeout(function(){
    var felder=["f_start","f_ml","f_kf"].map(function(k){return document.getElementById(k);}).filter(Boolean);
    var ziel=felder.find(function(e){return !String(e.value||"").trim();})||felder[0];
    if(!ziel)return;
    try{(ziel.closest(".fld")||ziel).scrollIntoView({block:"center"});}catch(e){}
    try{ziel.focus({preventScroll:true});}catch(e){}
  },0);
}
/* Live-Vorschau: rechnet Frist und Kosten schon beim Tippen – genau wie der gespeicherte Vertrag (1.36.0: mit
   Vertragsart, Status und „Kündbar zum“; Felder, die das Formular nicht zeigt, behalten ihren Wert) */
function formVorschau(){
  var tag=$("#kzTag");if(tag)tag.hidden=val("f_kz")!=="eigen";
  var box=$("#fVorschau");if(!box)return;
  var c=Object.assign({status:"aktiv",kosten_intervall:"monatlich"},(FORM&&FORM.id&&vertragById(FORM.id))||{});
  c.art=(FORM&&FORM.art)||"sonstiges";
  if($("#f_start"))c.vertragsstart=val("f_start")||null;
  [["f_ml","mindestlaufzeit_monate"],["f_kf","kuendigungsfrist_monate"],["f_vl","verlaengerung_monate"],["f_kosten","kosten"]].forEach(function(p){
    if($("#"+p[0]))c[p[1]]=valNum(p[0]);
  });
  if($("#f_iv"))c.kosten_intervall=val("f_iv")||"monatlich";
  if($("#f_kz"))c.details=Object.assign({},c.details,{kuendbar_zum:kuendbarAusFormular()});
  var teile=[];
  if(hatFristen(c.art)&&(c.mindestlaufzeit_monate!=null||c.verlaengerung_monate!=null||kuendbarZum(c))){
    var f=fristInfo(c);
    if(f.kind!=="unbekannt"&&f.label)teile.push("<b>"+esc(f.label)+"</b>"+(f.sub?" – "+esc(f.sub):""));
  }
  if(c.art==="fuehrerschein"&&$("#f_d_ausgestellt_am")){
    var fd={art:c.art,details:{ausgestellt_am:val("f_d_ausgestellt_am"),gueltig_bis:val("f_d_gueltig_bis")}},fi=terminInfo(fd);
    if(fi&&!fd.details.gueltig_bis)teile.push("<b>"+esc(fi.label)+"</b> – "+esc(fi.sub));
  }
  var pv=$("#pvBox");
  if(pv){pv.hidden=!preisAnders(FORM&&FORM.id?vertragById(FORM.id):null,c.kosten,c.kosten_intervall);$("#pvAb").hidden=val("f_pw")!=="neu";}
  var m=monatsBetrag(c);
  if(m>0&&c.kosten_intervall!=="monatlich")teile.push(tf("Entspricht {0} pro Monat ({1} pro Jahr).",eur(m),eur(m*12)));
  else if(m>0)teile.push(tf("{0} pro Jahr.",eur(m*12)));
  if(c.kuendigungsfrist_monate!=null&&c.mindestlaufzeit_monate>0&&c.kuendigungsfrist_monate>c.mindestlaufzeit_monate)
    teile.push(sym("alert")+" "+t("Die Kündigungsfrist ist länger als die Mindestlaufzeit – bitte prüfen."));
  box.hidden=!teile.length;
  var txt=$("#fVorschauTxt");if(txt)txt.innerHTML=teile.join("<br>");
}
async function speichereVertrag(){
  if(!FORM)return;
  var gewaehlt=val("f_art");
  if(!gewaehlt){toast(t("Bitte die Vertragsart wählen."),true);var fa=$("#f_art");if(fa){fa.focus();fa.classList.add("bad");}return;}
  if(gewaehlt!==FORM.art){artWechseln(gewaehlt);return;}   /* Felder der neuen Art erst zeigen */
  var a=artInfo(FORM.art),pr=artProfil(a.key);
  var anbieter=a.kein_anbieter?"":val("f_anbieter");
  /* Pflichtfelder: Anbieter (wo es einen gibt) + die Pflicht-Zusatzfelder der Art */
  var pflicht=(a.kein_anbieter?[]:["f_anbieter"]).concat(pr.pf.map(function(f){return "f_d_"+f;}));
  var leer=pflicht.filter(function(id){return $("#"+id)&&!val(id);});
  if(leer.length){
    leer.forEach(function(id){$("#"+id).classList.add("bad");});
    $("#"+leer[0]).focus();
    toast(t("Bitte die mit * markierten Felder ausfüllen."),true);return;
  }
  var zahlFelder=["f_kosten","f_ml","f_kf","f_vl"].concat(artFelder(a.key)
    .filter(function(fd){return fd.t==="eur"||fd.t==="num";}).map(function(fd){return "f_d_"+fd.k;}));
  if(zahlFehlt(zahlFelder)){toast(t("Bitte eine Zahl eingeben, z. B. 9,90."),true);return;}
  /* Grenzen: negativ oder absurd groß ergibt falsche Fristen (Jahr 2500) oder Kosten */
  var grenzen=[["f_kosten",0,10000000,"10.000.000"],["f_ml",0,600,"600"],["f_kf",0,120,"120"],["f_vl",0,600,"600"]];
  for(var gi=0;gi<grenzen.length;gi++){
    var gz=grenzen[gi],gw=$("#"+gz[0])?valNum(gz[0]):null;
    if(gw!=null&&(gw<gz[1]||gw>gz[2])){var gel=$("#"+gz[0]);gel.classList.add("bad");gel.focus();toast(tf("Bitte einen Wert zwischen 0 und {0} eingeben.",gz[3]),true);return;}
  }
  if($("#f_kz")&&kuendbarAusFormular()==="eigen"){var kzd=$("#f_kzd");kzd.classList.add("bad");kzd.focus();toast(t("Bitte das Datum für „Kündbar zum“ eintragen."),true);return;}
  /* MaLo-ID: Tippfehler fallen über die Prüfziffer auf */
  var maloEl=$("#f_d_malo");
  if(maloEl&&val("f_d_malo")&&!maloNorm(val("f_d_malo"))){maloEl.classList.add("bad");maloEl.focus();toast(t("Die MaLo-ID hat 11 Ziffern, die letzte ist eine Prüfziffer – bitte prüfen."),true);return;}
  /* Details: Felder der Art aus dem Formular; Angaben, die die Art nicht kennt
     (z. B. nach einem Art-Wechsel), bleiben erhalten statt still zu verschwinden. */
  var altDet=(FORM.id&&vertragById(FORM.id)&&vertragById(FORM.id).details)||{};
  var det=Object.assign({},altDet);
  artFelder(a.key).forEach(function(fd){
    var raw=val("f_d_"+fd.k);
    delete det[fd.k];
    if(!raw)return;
    if(fd.k==="kennzeichen")raw=kzNorm(raw);
    else if(fd.k==="malo")raw=maloNorm(raw)||raw;
    else if(FELD_GROSS[fd.k])raw=raw.toUpperCase().replace(/\s+/g,"");
    det[fd.k]=(fd.t==="eur"||fd.t==="num")?numOrNull(raw):raw;
  });
  if($("#f_kz")){delete det.kuendbar_zum;if(kuendbarAusFormular())det.kuendbar_zum=kuendbarAusFormular();}
  /* Ohne Anbieter (Ausweis, Fahrzeug): der Name kommt aus den Angaben */
  var name=[det.marke,det.modell].filter(Boolean).join(" ");
  var spalten={
    art:a.key,
    anbieter:anbieter||(a.kein_anbieter?(det.inhaber||name||det.kennzeichen||a.label):null),
    notizen:val("f_notizen")||null,
    details:Object.keys(det).length?det:null
  };
  if($("#f_person"))spalten.person_id=val("f_person")||null;
  /* Grundfelder nur, wenn das Profil sie zeigt – sonst bleiben vorhandene Werte unberührt */
  var g=function(f){return pr.felder.indexOf(f)>=0;};
  if(g("produkt"))spalten.produkt=val("f_produkt")||null;
  if(g("kundennummer"))spalten.kundennummer=val("f_kundennummer")||null;
  if(g("vertragsnummer"))spalten.vertragsnummer=val("f_vertragsnummer")||null;
  if(g("kosten")){spalten.kosten=valNum("f_kosten");spalten.kosten_intervall=val("f_iv")||"monatlich";}
  if(g("beginn"))spalten.vertragsstart=val("f_start")||null;
  if(g("ml"))spalten.mindestlaufzeit_monate=valNum("f_ml");
  if(g("kf"))spalten.kuendigungsfrist_monate=valNum("f_kf");
  if(g("vl"))spalten.verlaengerung_monate=valNum("f_vl");
  if(FORM.id&&g("kosten")&&$("#f_pw")&&val("f_pw")==="neu"){
    det=preisMerken(vertragById(FORM.id),det,spalten.kosten,spalten.kosten_intervall,isoOderNull(val("f_pab"))||todayISO());
    spalten.details=Object.keys(det).length?det:null;
  }
  /* Ganzzahl-Spalten runden, egal woher der Wert kommt */
  ["mindestlaufzeit_monate","verlaengerung_monate"].forEach(function(k){
    if(spalten[k]!=null)spalten[k]=Math.round(spalten[k]);
  });
  /* Plausibilität: warnen, nie blockieren */
  var warn=[];
  if(spalten.kuendigungsfrist_monate!=null&&spalten.mindestlaufzeit_monate>0&&spalten.kuendigungsfrist_monate>spalten.mindestlaufzeit_monate)
    warn.push(tf("Die Kündigungsfrist ({0}) ist länger als die Mindestlaufzeit.",fristTxt(spalten.kuendigungsfrist_monate)));
  if(spalten.vertragsstart&&spalten.vertragsstart>addMonthsISO(todayISO(),18))
    warn.push(tf("Der Vertragsbeginn liegt weit in der Zukunft ({0}).",fmtDate(spalten.vertragsstart)));
  if(spalten.kosten!=null&&spalten.kosten>3000&&spalten.kosten_intervall==="monatlich")
    warn.push(tf("Monatliche Kosten von {0} sind ungewöhnlich hoch – Tippfehler?",eur(spalten.kosten)));
  if(!FORM.id&&a.einzig&&vertraegeDerArt(a.key).some(function(c){return vertragPhase(c)==="laufend";}))
    warn.push(tf("Für „{0}“ gibt es schon einen aktiven Vertrag. Doppelt versichert?",a.label));
  warn=warn.concat(fahrzeugWarnungen(det));
  var fsBis=a.key==="fuehrerschein"?umtauschFrist(det.ausgestellt_am):null;
  if(fsBis&&istIsoDatum(det.gueltig_bis)&&det.gueltig_bis>fsBis)
    warn.push(tf("Nach dem Ausstellungsdatum endet die Umtauschfrist schon am {0}.",fmtDate(fsBis)));
  if(warn.length&&!await rueckfrage({titel:t("All-Home ist stutzig"),liste:warn,ja:t("Trotzdem speichern"),nein:t("Zurück")}))return;
  try{
    if(FORM.id){
      var r=await sb.from("contracts").update(spalten).eq("id",FORM.id).select("id");
      geschrieben(r,t("Nichts gespeichert – fehlende Berechtigung oder der Vertrag ist weg."));
    }else{
      spalten.household_id=HH.id;spalten.status="aktiv";
      var r2=await sb.from("contracts").insert(spalten).select("id").single();
      if(r2.error)throw r2.error;
      FORM.id=r2.data.id;
    }
    /* Ein mitgebrachtes Dokument gleich verknüpfen */
    if(FORM.prefill&&(FORM.prefill._docIds||FORM.prefill._docId)){
      var dids=FORM.prefill._docIds||[FORM.prefill._docId];
      var dFehl=0;
      for(var di=0;di<dids.length;di++){try{var dr=await sb.from("documents").update(spalten.person_id?{contract_id:FORM.id,person_id:spalten.person_id}:{contract_id:FORM.id}).eq("id",dids[di]);if(dr&&dr.error)dFehl++;}catch(e){dFehl++;}}
      if(dFehl)toast(t("Der Vertrag ist gespeichert, das Dokument ließ sich aber nicht verknüpfen."),true);
    }
    /* Dokumente des Vertrags ohne Person bekommen die Person des Vertrags */
    if(spalten.person_id){
      var ohneP=DOCS.filter(function(d){return d.contract_id===FORM.id&&!d.person_id&&!istMed(d);}).map(function(d){return d.id;});
      if(ohneP.length){var up=await sb.from("documents").update({person_id:spalten.person_id}).in("id",ohneP);if(up&&up.error)toast(t("Die Dokumente ließen sich der Person nicht zuordnen.")+" "+errMsg(up.error),true);}
    }
    /* Die Art muss angehakt sein, sonst wäre der Vertrag unsichtbar */
    if(!artAktiv(a.key)){
      try{await speichereSetup(aktiveArten().concat([a.key]),true);}catch(e){}
    }
    var zielId=FORM.id;
    /* FORM bleibt bis zum Wechsel: ein render() aus ladeDaten() zeichnet die Formularseite so nicht neu */
    closeModal(true);
    await ladeDaten();
    toastOk(t("Gespeichert"));
    formularVerlassen("#/vertrag?id="+zielId);
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Kündigen: Datum per Datumsauswahl statt Texteingabe „JJJJ-MM-TT" */
function kuendigenBlatt(id){
  var c=vertragById(id);if(!c)return;
  var f=fristInfo(c);
  /* Vorgabe: das Laufzeitende – bei „jederzeit kündbar“ heute plus Kündigungsfrist statt heute */
  var vorgabe=(f&&f.end)||todayISO();
  if(f&&f.kind==="flex"){var kfv=kfVon(c,true).kf;if(neuesRechtGilt(c))kfv=Math.min(kfv,1);if(kfv>=0&&kfv<=120)vorgabe=istMiete(c.art)&&kfv>0?mietEnde(todayISO(),kfv):addMonthsISO(todayISO(),kfv);}
  openModal('<h2 class="mhead">'+ic("schere")+' '+t("Als gekündigt markieren")+'</h2>'+
    '<p class="hint" style="margin:0 0 12px">'+esc(c.anbieter||artInfo(c.art).label)+'</p>'+
    fld(t("Gekündigt zum"),'<input class="inp" id="k_zum" type="date" value="'+esc(vorgabe)+'">')+
    '<div class="factions" style="margin-top:16px;flex-direction:column">'+
      '<button class="btn full" data-a="v-kuend-ok" data-id="'+esc(c.id)+'">'+ic("check")+' '+t("Speichern")+'</button>'+
      '<button class="btn ghost full" data-a="modal-close">'+t("Abbrechen")+'</button>'+
    '</div>');
}
async function setzeStatus(id,status,zum){
  var c=vertragById(id);
  var vorher=c?{status:c.status,zum:c.gekuendigt_zum||null,am:c.gekuendigt_am||null}:null;
  zum=(status==="gekuendigt")?(zum||null):null;
  try{
    var r=await sb.from("contracts").update({status:status,gekuendigt_zum:zum}).eq("id",id).select("id");
    geschrieben(r,t("Nichts gespeichert – fehlende Berechtigung oder der Vertrag ist weg."));
    await ladeDaten();render();
    var msg=status==="gekuendigt"?t("Als gekündigt markiert"):t("Wieder aktiv"),wiederAktiv=status!=="gekuendigt";
    if(vorher&&vorher.status!==status)toastRueck(msg,function(){return statusZurueck(id,vorher);},wiederAktiv);
    else toast(msg,false,null,wiederAktiv);
  }catch(e){toast(t("Änderung fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Rückgängig: genau der alte Stand, auch Kündigungstermin und -datum (der Trigger übernimmt ein früheres Datum) */
async function statusZurueck(id,v){
  try{
    var neu={status:v.status,gekuendigt_zum:v.zum};
    if(v.status==="gekuendigt"&&v.am)neu.gekuendigt_am=v.am;
    var r=await sb.from("contracts").update(neu).eq("id",id).select("id");
    geschrieben(r,t("Nichts gespeichert – fehlende Berechtigung oder der Vertrag ist weg."));
    await ladeDaten();render();
    toast(t("Rückgängig gemacht"));
  }catch(e){toast(t("Änderung fehlgeschlagen")+": "+errMsg(e),true);}
}
async function loescheVertrag(id){
  var c=vertragById(id);if(!c)return;
  if(!await rueckfrage({titel:tf("„{0}“ löschen?",c.anbieter||artInfo(c.art).label),text:t("Liegt noch 30 Tage im Papierkorb. Zugeordnete Dokumente bleiben."),ja:t("Vertrag löschen"),gefahr:true}))return;
  closeModal(true);
  try{
    await papierkorbSetzen("contracts",[id],true,t("Es wurde nichts gelöscht – fehlende Berechtigung oder der Vertrag ist schon weg."));
    await ladeDaten();
    toastRueck(t("Vertrag gelöscht"),function(){return papierkorbZurueck("contracts",[id]);},true);
    go("#/vertraege");
  }catch(e){toast(t("Löschen fehlgeschlagen")+": "+errMsg(e),true);}
}

/* ================= Kalender-Export (.ics) ================= */
function icsEsc(s){return String(s).replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\r\n?|\n/g,"\\n");}
function icsExport(id){
  var c=vertragById(id);if(!c)return;
  var f=fristInfo(c);
  if(!f.lastDay){toast(t("Für diesen Vertrag ist keine Frist berechenbar."),true);return;}
  var a=artInfo(c.art||"sonstiges");
  var name=(c.anbieter||a.label)+(c.produkt?" – "+c.produkt:"");
  var dt=f.lastDay.replace(/-/g,"");
  var stamp=new Date().toISOString().replace(/[-:]/g,"").slice(0,15)+"Z";
  var zeilen=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//All-Home//DE","BEGIN:VEVENT",
    "UID:allhome-"+c.id+"-"+dt+"@all-home","DTSTAMP:"+stamp,"DTSTART;VALUE=DATE:"+dt,
    "SUMMARY:"+icsEsc("⏰ "+tf("Kündigungsfrist: {0}",name)),
    "DESCRIPTION:"+icsEsc(tf("Letzter Kündigungstag für {0}. Kündbar zum {1} – ohne Kündigung verlängert sich der Vertrag.",name,fmtDate(f.end))),
    "BEGIN:VALARM","TRIGGER:-P14D","ACTION:DISPLAY",
    "DESCRIPTION:"+icsEsc(tf("In 14 Tagen: Kündigungsfrist {0}",name)),"END:VALARM",
    "END:VEVENT","END:VCALENDAR"];
  var blob=new Blob([zeilen.join("\r\n")],{type:"text/calendar;charset=utf-8"});
  lade(blob,"kuendigungsfrist-"+(c.anbieter||"vertrag").toLowerCase().replace(/[^a-z0-9]+/g,"-")+".ics");
  toastOk(t("Kalender-Datei erstellt"));
}
function lade(blob,name){
  if(istApp()){appSpeichern(blob,name);return;}
  var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;
  document.body.appendChild(a);a.click();a.remove();
  /* Safari liest die Adresse erst, wenn der Download anläuft – zu frühes Freigeben bricht ihn ab */
  var u=a.href;setTimeout(function(){URL.revokeObjectURL(u);},40000);
}

/* ================= Dokumente =================
   Dokumente hängen am Vertrag. Die KI liest sie aus, All-Home schlägt die
   Zuordnung vor – gespeichert wird erst, wenn du bestätigst. */
function dtInfo(k){var o=DOCTYPE[k]||DOCTYPE.sonstiges;return {icon:o.icon,label:t(o.label)};}
/* Eine gescannte Nebenkostenabrechnung heißt zuerst nach dem Scan-Tag. Gehört sie zu einem Zeitraum, nennt der Titel ihn –
   sonst stünden mehrere Jahre mit demselben Namen untereinander (1.41.1). Selbst vergebene Titel bleiben. */
var NK_SCANTITEL=/^(Расчёт [^()]*\()?Nebenkostenabrechnung\)? \d{2}\.\d{2}\.\d{4}$/;
function docTitel(d){
  var n=d&&d.nk_id&&NK_SCANTITEL.test(d.titel||"")?nkById(d.nk_id):null;
  if(n)return tf("Nebenkosten {0}",nkLabel(n));
  return (d&&aiVal(d,"titel"))||(d&&d.filename)||t("Dokument");
}
function docDatum(d){return d.doc_date||tsTag(d.created_at);}
function istMed(d){return d.bereich==="medizin";}

/* ---- Zweisprachige KI-Texte (ai_lang + i18n) ---- */
function aiLangOf(r){return (r&&r.ai_lang)||"de";}
function aiVal(r,key){
  if(!r)return null;
  if(curLang===aiLangOf(r))return r[key];
  var box=r.i18n&&r.i18n[curLang];
  var v=box?box[key]:null;
  return (v==null||v==="")?r[key]:v;
}
function aiExt(d,key){
  var ext=(d&&d.extracted)||{};
  if(!d||curLang===aiLangOf(d))return ext[key];
  var box=d.i18n&&d.i18n[curLang];
  var v=box?box[key]:null;
  return (v==null||v===""||(Array.isArray(v)&&!v.length))?ext[key]:v;
}

/* Dokumentzeile mit Auge und Download: die Zeile öffnet wie bisher die Details, das Auge zeigt die Datei sofort,
   der Pfeil nach unten lädt sie direkt herunter (mehrere Bildseiten als ein PDF).
   Ohne gespeicherte Datei bleibt es die normale Zeile mit Pfeil. attr: Zusatz-Attribute der Zeile (Suche, Filter) */
function blickZeile(d,aktion,inhalt,attr){
  if(!d.storage_path)return '<button class="drow3" data-a="'+aktion+'" data-id="'+d.id+'"'+(attr||"")+'>'+inhalt+'<span class="go">'+ic("right",16)+'</span></button>';
  return '<div class="drow3 blick"'+(attr||"")+'>'+
    '<button class="dzeile" data-a="'+aktion+'" data-id="'+d.id+'">'+inhalt+'</button>'+
    '<button class="ibtn dblick" data-a="d-view" data-id="'+d.id+'" aria-label="'+esc(t("Dokument ansehen"))+'" title="'+esc(t("Dokument ansehen"))+'">'+ic("auge",20)+'</button>'+
    '<button class="ibtn dblick" data-a="d-laden" data-id="'+d.id+'" aria-label="'+esc(t("Herunterladen"))+'" title="'+esc(t("Herunterladen"))+'">'+ic("download",20)+'</button></div>';
}
/* Symbol, Titel, Art und Datum – für Suche und „Zuletzt abgelegt“ */
function dokKurzInhalt(d,datum){
  var ty=istMed(d)?medTypInfo(d.med_typ):dtInfo(d.doc_type);
  return '<span class="di">'+sym(ty.icon)+'</span><span class="db"><span class="dn">'+esc(docTitel(d))+'</span>'+
    '<span class="dm"><span>'+ty.label+'</span><span>'+fmtDate(datum||docDatum(d))+'</span></span></span>';
}
/* Start: die drei zuletzt abgelegten Dokumente (auch Arztdokumente), neueste zuerst */
function zuletztBlock(){
  var neu=DOCS.filter(function(d){return d.storage_path;}).slice()
    .sort(function(a,b){return String(b.created_at||"").localeCompare(String(a.created_at||""));}).slice(0,3);
  if(!neu.length)return "";
  return '<div class="sect">'+t("Zuletzt abgelegt")+'</div><section class="card"><div class="dlist">'+
    neu.map(function(d){return blickZeile(d,"d-open",dokKurzInhalt(d));}).join("")+'</div>'+
    (alleDokumente().length?'<a class="lnk" href="#/dokumente?von=start">'+t("Alle Dokumente")+'</a>':"")+'</section>';
}

/* Regelmäßiger Beitrag, den ein Schein, Vertrag oder eine Preisänderung nennt: {b, iv} (1.40.2) */
function dokBeitrag(d){
  var x=(d&&d.extracted)||{},b=numOrNull(x.kosten);
  return b>0&&/^(police|vertrag|preisaenderung)$/.test(d.doc_type||"")?{b:b,iv:INTERVALL_LABEL[x.kostenIntervall]?x.kostenIntervall:""}:null;
}
/* Rechnungsbetrag, sonst der genannte Beitrag mit Rhythmus */
function dokBetragTxt(d){
  var r=numOrNull(((d&&d.extracted)||{}).betrag),x=r==null?dokBeitrag(d):null;
  return r!=null?eur(r):x?(x.iv?betragJe(x.b,x.iv):eur(x.b)):"";
}
/* ---- Dokumentliste an einem Vertrag (mit Lücken-Anzeige) ---- */
function dokListe(c){
  var doks=DOCS.filter(function(d){return d.contract_id===c.id;});
  var zeilen=doks.map(function(d){
    var ty=dtInfo(d.doc_type),bt=dokBetragTxt(d);
    return blickZeile(d,"d-open",
      '<span class="di">'+sym(ty.icon)+'</span>'+
      '<span class="db"><span class="dn">'+esc(docTitel(d))+'</span>'+
      '<span class="dm"><span>'+ty.label+'</span><span>'+fmtDate(docDatum(d))+'</span>'+
      (bt?'<span>'+bt+'</span>':"")+'</span></span>');
  }).join("");
  /* Dokumenten-Lücken: welche Unterlage fehlt? „Brauche ich nicht“ (Haushalt vervollständigen) blendet sie aus */
  var soll=sollDoks(c);
  var fehlt=(istErledigt("unterlagen:"+c.id)?[]:fehlendeDoks(c)).map(function(k){
    return '<a class="drow3 fehlt" href="#/neu?vertrag='+c.id+'">'+
      '<span class="di">'+ic("plus",16)+'</span>'+
      '<span class="db"><span class="dn">'+t(soll[k])+' '+t("fehlt")+'</span>'+
      '<span class="dm"><span>'+t("tippen zum Hinzufügen")+'</span></span></span></a>';
  }).join("");
  if(!zeilen&&!fehlt)return '<p class="hint">'+t("Noch keine Dokumente zugeordnet.")+'</p>';
  return '<div class="dlist">'+zeilen+fehlt+'</div>';
}

/* ================= Hochladen ================= */
var ALLOWED_IMG={"image/jpeg":1,"image/png":1,"image/webp":1,"image/gif":1};
var IMPORT={laeuft:false,abbruch:false,gesamt:0,fertig:0,ergebnisse:[],guthabenLeer:false};
var REVIEW=null;   /* zuletzt eingelesenes Dokument zur Bestätigung */
/* Unter „Neu hinzufügen › Art“ hochgeladen: diese Art gilt für den Vorschlag (Dokument-ID → Art) */
var ZIEL_ART_DOK={};

function viewNeu(){
  var p=route().params;
  var zielVertrag=p.vertrag?vertragById(p.vertrag):null;
  var zielArt=p.art?artInfo(p.art):null;
  if(REVIEW)return topBar()+seitenTitel(t("Dokument prüfen"))+reviewKarte();
  if(IMPORT.ergebnisse.length&&!IMPORT.laeuft)return topBar()+seitenTitel(t("Eingelesen"))+importBericht();
  /* 1.29.0: dieselben Wege wie im Blatt hinter ＋; das Ziel (Vertrag oder Art) kommt aus der Adresse */
  var zv=zielVertrag?zielVertrag.id:null,za=p.art&&ARTEN[p.art]?p.art:null;
  return topBar()+seitenTitel(t("Neu hinzufügen"))+
    (zielVertrag?'<div class="sug info nziel"><span class="si">'+ic("link")+'</span><div class="sb2">'+
      '<div class="st">'+tf("Wird {0} zugeordnet",esc(zielVertrag.anbieter||artInfo(zielVertrag.art).label))+'</div></div></div>':"")+
    (zielArt&&!zielVertrag?'<div class="sug info nziel"><span class="si">'+sym(zielArt.icon)+'</span><div class="sb2">'+
      '<div class="st">'+esc(zielArt.label)+'</div></div></div>':"")+
    '<section class="card">'+
      neuWege({vertrag:zv,art:za,hand:!zv})+
      '<div id="aiWork" class="abrbusy"'+(IMPORT.laeuft&&ARBEIT_TXT?"":" hidden")+'><span class="spin"></span><span id="aiMsg">'+esc(IMPORT.laeuft?ARBEIT_TXT:"")+'</span></div>'+
    '</section>';
}
/* Der Text bleibt gemerkt: wer die Datei außerhalb der Neu-Seite wählt, sieht die Anzeige, sobald die Seite steht (1.24.0) */
var ARBEIT_TXT="";
function zeigeArbeit(txt){
  ARBEIT_TXT=txt||"";
  var w=$("#aiWork"),m=$("#aiMsg");
  if(w)w.hidden=false;
  if(m)m.textContent=txt;
}
function versteckeArbeit(){ARBEIT_TXT="";var w=$("#aiWork");if(w)w.hidden=true;}

/* Bild verkleinern (1-GB-Grenze im Speicher) */
function bildKlein(file){
  return new Promise(function(ok,fehler){
    var url=URL.createObjectURL(file),img=new Image();
    img.onload=function(){
      var max=1800,w=img.naturalWidth,h=img.naturalHeight;
      var s=Math.min(1,max/Math.max(w,h));
      var cv=document.createElement("canvas");cv.width=Math.round(w*s);cv.height=Math.round(h*s);
      cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height);
      URL.revokeObjectURL(url);
      cv.toBlob(function(b){b?ok(b):fehler(new Error(t("Bild konnte nicht verarbeitet werden.")));},"image/jpeg",0.82);
    };
    img.onerror=function(){URL.revokeObjectURL(url);fehler(new Error(t("Bildformat wird nicht unterstützt. Bitte JPG, PNG oder PDF.")));};
    img.src=url;
  });
}
function bytesBase64(bytes){
  var bin="",chunk=0x8000;
  for(var i=0;i<bytes.length;i+=chunk)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
  return btoa(bin);
}
/* Supabase-Storage verträgt nur ASCII im Pfad */
/* Eindeutiger Ablageort im Speicher dieses Hauses */
function neuerPfad(name){return HH.id+"/"+Date.now()+"_"+Math.random().toString(36).slice(2,7)+"_"+name;}
function pfadName(name){
  var s=String(name||"dokument");
  try{s=s.normalize("NFC");}catch(e){}
  s=s.replace(/[äöüÄÖÜß]/g,function(c){return {"ä":"ae","ö":"oe","ü":"ue","Ä":"Ae","Ö":"Oe","Ü":"Ue","ß":"ss"}[c];});
  try{s=s.normalize("NFKD").replace(/[̀-ͯ]/g,"");}catch(e){}
  return s.replace(/[^A-Za-z0-9._\-]+/g,"_").slice(-80);
}
function netzFehler(e){
  var m=errMsg(e).toLowerCase();
  if(m.indexOf("failed to fetch")>=0||m.indexOf("load failed")>=0||m.indexOf("network")>=0||m.indexOf("timeout")>=0)
    return t("Netzwerkfehler beim Hochladen – bitte Verbindung prüfen und erneut versuchen.");
  return errMsg(e);
}
async function hochladenMitWiederholung(pfad,bytes,mime){
  var letzter=null;
  for(var i=0;i<3;i++){
    if(i)await new Promise(function(r){setTimeout(r,700*i);});
    try{
      var up=await sb.storage.from(BUCKET).upload(pfad,bytes,{contentType:mime,upsert:false});
      if(!up.error)return up;
      if(i>0&&/exist|dupli|409/i.test(errMsg(up.error)))return {data:{path:pfad},error:null};
      letzter=up.error;
      if(netzFehler(up.error)===errMsg(up.error))return up;  /* echter Fehler: nicht wiederholen */
    }catch(e){letzter=e;}
  }
  return {error:letzter};
}

/* „Datei auswählen“ außerhalb der Neu-Seite (1.24.0): die Auswahl öffnet sich gleich hier, gelesen wird auf der Neu-Seite */
var DATEI_ZIEL=null;
function dateiWaehlen(ziel){
  var inp=document.getElementById("fWahl");
  if(!inp){
    inp=document.createElement("input");inp.type="file";inp.id="fWahl";inp.accept="application/pdf,image/*";inp.multiple=true;inp.hidden=true;
    document.body.appendChild(inp);
  }
  DATEI_ZIEL=ziel||{};
  inp.click();
}
async function dateienVerarbeiten(files,ziel){
  files=Array.prototype.slice.call(files||[]).filter(Boolean);
  if(!files.length)return;
  if(!HH){toast(t("Kein Haushalt aktiv."),true);return;}
  if(IMPORT.laeuft){toast(t("Es läuft bereits ein Import."),true);return;}
  IMPORT={laeuft:true,abbruch:false,gesamt:files.length,fertig:0,ergebnisse:[],guthabenLeer:false};
  REVIEW=null;
  for(var i=0;i<files.length;i++){
    IMPORT.fertig=i;
    zeigeArbeit(files.length>1?tf("Dokument {0} von {1} wird gelesen …",i+1,files.length)
                              :t("All-Home liest das Dokument … (10–30 Sek.)"));
    try{await einesVerarbeiten(files[i],ziel);}
    catch(e){fehlerMelden("Import",e);IMPORT.ergebnisse.push({name:files[i].name||t("Datei"),icon:"alert",text:errMsg(e)});}
  }
  await ladeDaten();
  /* Was laut KI zusammengehört (Vorder-/Rückseite, Seiten eines Schreibens), wird gleich ein Dokument */
  if(files.length>1){zeigeArbeit(t("Seiten werden zusammengeführt …"));await seitenZusammenfuehren(IMPORT.ergebnisse.map(function(r){return r.docId;}).filter(Boolean));}
  /* Nebenkostenabrechnungen gleich dem passenden Zeitraum zuordnen (oder ihn anlegen) */
  await nkNachUpload(IMPORT.ergebnisse.map(function(r){return r.docId;}).filter(Boolean),zeigeArbeit);
  /* Am Vertrag hochgeladen: leere Vertragsfelder gleich aus dem Dokument füllen */
  if(ziel&&ziel.vertrag){
    var ergU=await vertragErgaenzen(ziel.vertrag,IMPORT.ergebnisse.map(function(r){return r.docId;}).filter(Boolean));
    if(ergU.length){await ladeDaten();toastOk(tf("Ergänzt: {0}",ergU.join(", ")));}
  }
  /* Text für die Suche im Hintergrund – erst jetzt, da zusammengeführte Seiten ein Dokument sind (1.37.0) */
  suchtextEinreihen(IMPORT.ergebnisse.map(function(r){return r.docId;}));
  IMPORT.laeuft=false;versteckeArbeit();
  /* Genau ein Dokument → direkt zur Bestätigung (Nebenkosten: zur Abrechnung), sonst Sammelbericht */
  var einz=IMPORT.ergebnisse.length===1&&IMPORT.ergebnisse[0].docId?dokById(IMPORT.ergebnisse[0].docId):null;
  if(einz&&einz.nk_id){IMPORT.ergebnisse=[];nkZugeordnetMelden(einz.nk_id);go("#/nebenkosten?id="+einz.nk_id);return;}
  if(einz){REVIEW=einz;IMPORT.ergebnisse=[];}
  render();
}
async function einesVerarbeiten(file,ziel){
  var istPdf=file.type==="application/pdf"||/\.pdf$/i.test(file.name||"");
  if(!istPdf&&!ALLOWED_IMG[file.type]&&!/^image\//.test(file.type))
    throw hinweisFehler(t("Format nicht unterstützt (nur PDF oder Foto)."));
  if(istPdf&&file.size>12*1024*1024)throw hinweisFehler(t("PDF größer als 12 MB"));
  var blob=file,mime=file.type||"application/pdf",name=file.name||("scan-"+Date.now()+".jpg");
  if(!istPdf){blob=await bildKlein(file);mime="image/jpeg";name=name.replace(/\.[^.]+$/,"")+".jpg";}

  var bytes=new Uint8Array(await blob.arrayBuffer());
  /* Dubletten über den Inhalt erkennen: kein Upload, keine KI-Kosten */
  var hash=null;
  try{
    var hb=await crypto.subtle.digest("SHA-256",bytes);
    hash=Array.prototype.map.call(new Uint8Array(hb),function(x){return x.toString(16).padStart(2,"0");}).join("");
  }catch(e){}
  if(hash){
    var dup=DOCS.find(function(d){return d.content_hash===hash;});
    if(dup){
      IMPORT.ergebnisse.push({name:name,icon:"ueberspringen",
        text:tf("übersprungen – gleich wie „{0}“",dup.filename||"?"),docId:null});
      return;
    }
  }
  var pfad=neuerPfad(pfadName(name));
  var up=await hochladenMitWiederholung(pfad,bytes,mime);
  if(up.error)throw new Error(netzFehler(up.error));
  var ins=await sb.from("documents").insert({
    household_id:HH.id,filename:name,storage_path:pfad,mime_type:mime,
    size_bytes:bytes.length,doc_type:"sonstiges",content_hash:hash,
    contract_id:(ziel&&ziel.vertrag)||null
  }).select("*").single();
  if(ins.error){
    await nebenbei("Aufräumen",function(){return sb.storage.from(BUCKET).remove([pfad]);});
    throw new Error(netzFehler(ins.error));
  }
  var reihe=ins.data,ext=null;
  if(ziel&&ziel.art&&ARTEN[ziel.art])ZIEL_ART_DOK[reihe.id]=ziel.art;
  /* KI-Auslesung */
  try{
    var antwort=await edgeRuf(EDGE_EXTRACT,{fileBase64:bytesBase64(bytes),mimeType:mime,model:kiStufeVon(ziel),lang:curLang});
    ext=antwort.dokument||null;
  }catch(e){
    if(e&&e.code==="ki_guthaben"){
      IMPORT.guthabenLeer=true;
      await kiSpaeter(reihe.id);
      IMPORT.ergebnisse.push({name:name,icon:"sanduhr",text:t("gespeichert – KI-Guthaben leer, Analyse später"),docId:reihe.id});
      return;
    }
    if(nkKiGesperrt(e)){
      await kiSpaeter(reihe.id);
      IMPORT.ergebnisse.push({name:name,icon:"sanduhr",text:t("gespeichert – Analyse später")+": "+errMsg(e),docId:reihe.id});
      return;
    }
    IMPORT.ergebnisse.push({name:name,icon:"alert",text:t("abgelegt, aber KI-Analyse fehlgeschlagen"),docId:reihe.id});
    return;
  }
  if(!ext){
    IMPORT.ergebnisse.push({name:name,icon:"alert",text:t("abgelegt, nichts erkannt"),docId:reihe.id});
    return;
  }
  /* Ließ sich das Gelesene nicht speichern, darf nicht „eingelesen“ dastehen */
  var kiSp=null;
  try{var ku=await sb.from("documents").update(kiFelder(ext,name,false)).eq("id",reihe.id);if(ku&&ku.error)kiSp=ku.error;}catch(e){kiSp=e;}
  if(kiSp){fehlerMelden("Import KI",kiSp);IMPORT.ergebnisse.push({name:name,icon:"alert",text:t("abgelegt, aber KI-Analyse fehlgeschlagen")+": "+errMsg(kiSp),docId:reihe.id});return;}
  IMPORT.ergebnisse.push({name:name,icon:"check",text:t("eingelesen"),docId:reihe.id});
}
/* Was die KI gelesen hat → Spalten des Dokuments. med: im Gesundheitsbereich gescannt */
function kiFelder(ext,name,med){
  var upd={extracted:ext,ai_lang:curLang,
    doc_type:(ext.docType&&DOCTYPE[ext.docType])?ext.docType:"sonstiges",
    doc_date:isoOderNull(ext.datum),zusammenfassung:ext.zusammenfassung||null,
    titel:(ext.titel||name||"").slice(0,80)};
  if(ext.istMedizin||med){
    upd.bereich="medizin";
    upd.fachrichtung=(ext.fachrichtung&&FACH[ext.fachrichtung])?ext.fachrichtung:"sonstiges";
    upd.arzt=ext.arzt||null;
    upd.med_typ=(ext.medTyp&&MEDTYP[ext.medTyp])?ext.medTyp:(ext.docType==="rechnung"?"rechnung":"sonstiges");
    upd.betrag=ext.betrag!=null?numOrNull(ext.betrag):null;
    upd.behandlungsdatum=isoOderNull(ext.datum);
  }
  return upd;
}
/* Edge-Function aufrufen und Guthaben-/Fehlercode herausziehen */
async function edgeRuf(fn,body){
  body=Object.assign({household_id:HH?HH.id:null},body);
  /* Dokument auslesen: bekannte Praxen mitgeben, damit dieselbe Praxis gleich heißt (butler-extract v26) */
  if(fn==="butler-extract"&&!body.modus&&body.aerzte===undefined){try{body.aerzte=bekannteAerzte();}catch(e){}}
  var r=await sb.functions.invoke(fn,{body:body});
  if(r.error){
    var code=null,msg=null;
    try{
      if(r.error.context&&typeof r.error.context.json==="function"){
        var jb=await r.error.context.json();
        if(jb){code=jb.code||null;msg=jb.error||null;}
      }
    }catch(e){}
    var err=new Error(msg||errMsg(r.error));err.code=code;throw err;
  }
  var b=r.data||{};
  if(b.error){var e2=new Error(b.error);e2.code=b.code||null;throw e2;}
  return b;
}

/* ================= Bestätigung nach dem Einlesen ================= */
/* Welche Art passt zu dem, was die KI gelesen hat?
   Reihenfolge der Belege (der erste eindeutige gewinnt):
   1. die feine Art, die die KI selbst aus dem Katalog gewählt hat (ext.art, ab butler-extract v21)
   2. Stichwörter in Produkt und Titel   3. Stichwörter im Anbieternamen
   4. die grobe KI-Kategorie – die Zusammenfassung zählt nur, wenn diese nichts Genaues sagt.
   Stichwörter stehen zentral in ART_REGELN: „teil“ = irgendwo im Wort (lange, eindeutige Stämme,
   auch in Zusammensetzungen wie Privathaftpflicht), „wort“ = nur am Wortanfang, „ganz“ = nur als ganzes Wort,
   „nicht“ = schließt die Regel aus. So steckt „gez“ nicht mehr in „eingezogen“, „auto“ nicht in „automatisch“,
   „verein“ nicht in „Vereinbarung“. Texte werden vorher vereinheitlicht (ä→ae, Satzzeichen→Leerzeichen). */
var ART_REGELN=[
  /* Ausweise zuerst: das Dokument IST der Eintrag */
  ["fuehrerschein",{teil:["fuehrerschein","fahrerlaubnis"]}],
  ["personalausweis",{teil:["personalausweis"]}],
  ["reisepass",{teil:["reisepass"]}],
  ["fahrzeug",{teil:["zulassungsbescheinigung","fahrzeugbrief","fahrzeugschein"]}],
  /* Versicherungen: die engen vor den weiten */
  ["tierhalter",{teil:["tierhalter","hundehaftpflicht","pferdehaftpflicht"]}],
  ["tierkranken",{teil:["tierkranken","hundekranken","katzenkranken","tier op versicherung"]}],
  ["kfz_steuer",{teil:["kraftfahrzeugsteuer","kfz steuer","kfzsteuer"]}],
  ["kfz_vers",{teil:["kfz versicherung","kfzversicherung","kfz haftpflicht","autoversicherung","kraftfahrtversicherung","kraftfahrzeugversicherung","teilkasko","vollkasko"],ganz:["kfz"]}],
  ["haftpflicht",{teil:["privathaftpflicht","haftpflichtversicherung","privat haftpflicht"],ganz:["phv","haftpflicht"],
    nicht:["kfz","kraftfahr","tierhalter","hundehaft","pferdehaft","bauherr","gewaesserschaden","oeltank","berufshaft","betriebshaft","vermoegensschaden"]}],
  ["hausrat",{teil:["hausrat"]}],
  ["wohngebaeude",{teil:["wohngebaeude","gebaeudeversicherung"]}],
  ["rechtsschutz",{teil:["rechtsschutz"],nicht:["schadenersatz rechtsschutz","schadensersatz rechtsschutz"]}],
  ["bu",{teil:["berufsunfaehig","erwerbsunfaehig"]}],
  ["unfall",{teil:["unfallversicherung","unfallvers","unfallschutz","unfallpolice"]}],
  ["zahnzusatz",{teil:["zahnzusatz","zahnersatzvers","zahnversicherung","zahnschutz"]}],
  ["risikoleben",{teil:["risikoleben","risiko lebensvers","todesfallschutz"]}],
  ["reise_vers",{teil:["reiseversicherung","reiseruecktritt","reiseabbruch","auslandskranken","auslandsreisekranken"]}],
  ["elektronik",{teil:["handyversicherung","smartphoneversicherung","elektronikversicherung","geraeteversicherung","displayschutz"]}],
  ["fahrrad_vers",{teil:["fahrradversicherung","e bike versicherung","ebike versicherung","radversicherung"]}],
  ["kranken",{teil:["krankenversicherung","krankenkasse","krankenvollvers","krankenzusatz","pflegeversicherung","pflegezusatz","techniker krankenkasse"],ganz:["aok","dak","hkk","ikk","bkk"]}],
  ["rente",{teil:["riester","ruerup","rentenversicherung","altersvorsorge","pensionskasse","direktversicherung","betriebsrente"]}],
  /* Wohnen */
  ["miete",{teil:["mietvertrag","kaltmiete","warmmiete","mieterhoehung","wohnungsmiete"]}],
  ["garage",{teil:["garagenmiet","stellplatzmiet","tiefgaragenstellplatz","garagenvertrag"]}],
  ["eigentum",{teil:["baufinanzierung","immobilienfinanzierung","immobiliendarlehen","hypothek","grundschuld","annuitaetendarlehen"]}],
  ["hausverwaltung",{teil:["hausverwaltung","hausgeld","eigentuemergemeinschaft","wohnungseigentuemer"]}],
  ["fernwaerme",{teil:["fernwaerme","nahwaerme"]}],
  ["heizoel",{teil:["heizoel","holzpellets","pellets","fluessiggas"]}],
  ["heizungswartung",{teil:["heizungswartung","thermenwartung","wartungsvertrag heizung"]}],
  ["schornsteinfeger",{teil:["schornsteinfeger","feuerstaettenschau","kehrbezirk"]}],
  ["muell",{teil:["muellabfuhr","abfallgebuehr","abfallwirtschaft","muellgebuehr","restmuell","abfallentsorgung"]}],
  ["strom",{teil:["stromliefer","stromvertrag","stromtarif","oekostrom","strompreis","stromrechnung","stromabschlag"]}],
  ["gas",{teil:["gasliefer","gasvertrag","gastarif","erdgas","gasrechnung","gasabschlag"]}],
  ["wasser",{teil:["wasserversorg","trinkwasser","abwasser","wassergebuehr","wasserzweckverband"]}],
  /* Mobilität */
  ["leasing",{teil:["leasing","autofinanzierung","fahrzeugfinanzierung"]}],
  ["oepnv",{teil:["deutschlandticket","deutschland ticket","oepnv","monatskarte","jobticket","verkehrsverbund","bahncard","abo ticket"]}],
  /* Kommunikation & Medien */
  ["mobilfunk",{teil:["mobilfunk","handyvertrag","prepaid","sim karte","simkarte"],nicht:["kreditkarte"]}],
  ["internet",{teil:["glasfaser","festnetz","breitband","internetanschluss","kabelinternet"],ganz:["dsl","vdsl","adsl"]}],
  ["streaming_musik",{teil:["spotify","apple music","deezer","tidal","amazon music","youtube music"]}],
  ["streaming_video",{teil:["netflix","disney","prime video","amazon prime","dazn","paramount","rtl plus","magenta tv","waipu"],ganz:["sky","joyn"]}],
  ["presse",{teil:["zeitung","zeitschrift","zeitungsabo"]}],
  ["cloud",{teil:["icloud","google one","dropbox","microsoft 365","office 365","onedrive","adobe creative","cloud speicher"]}],
  /* Finanzen */
  ["kreditkarte",{teil:["kreditkarte","mastercard","american express"],ganz:["visa","amex"]}],
  ["girokonto",{teil:["girokonto","kontofuehrung","kontoauszug","kontomodell"]}],
  ["bauspar",{teil:["bauspar"]}],
  ["depot",{teil:["wertpapierdepot","depotauszug","sparplan","depotfuehrung"],ganz:["depot","etf"]}],
  ["kredit",{teil:["ratenkredit","kreditvertrag","darlehensvertrag","konsumentenkredit"]}],
  /* Mitgliedschaften */
  ["fitness",{teil:["fitness","mcfit","clever fit","john reed","urban sports","kieser training"],ganz:["gym"]}],
  ["autoclub",{teil:["automobilclub","auto club europa"],ganz:["adac","avd","ace"]}],
  ["verein",{teil:["sportverein","turnverein","fussballverein","musikverein","foerderverein","mitgliedsbeitrag"],ganz:["verein"]}],
  /* Pflichten */
  ["rundfunk",{teil:["rundfunk","beitragsservice","ard zdf"],ganz:["gez"]}],
  ["grundsteuer",{teil:["grundsteuer"]}]
];
function artText(s){
  s=String(s||"").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss");
  return " "+s.replace(/[^a-z0-9]+/g," ").trim()+" ";
}
/* Erste passende Regel für einen (vereinheitlichten) Text, sonst null */
function stichwortArt(s){
  if(!s||s.length<3)return null;
  for(var i=0;i<ART_REGELN.length;i++){
    var r=ART_REGELN[i][1];
    if(r.nicht&&r.nicht.some(function(w){return s.indexOf(w)>=0;}))continue;
    if((r.teil&&r.teil.some(function(w){return s.indexOf(w)>=0;}))||
       (r.wort&&r.wort.some(function(w){return s.indexOf(" "+w)>=0;}))||
       (r.ganz&&r.ganz.some(function(w){return s.indexOf(" "+w+" ")>=0;})))
      return ARTEN[ART_REGELN[i][0]]?ART_REGELN[i][0]:null;
  }
  return null;
}
/* Arten, die nichts Genaues sagen – dann dürfen schwächere Belege entscheiden */
function artUngenau(a){return !a||a==="sonstiges"||a==="vers_sonst"||a==="verein";}
function artAusExtrakt(ext){
  if(!ext)return "sonstiges";
  if(ext.istMedizin)return "sonstiges";
  if(ext.docType==="fahrzeugschein")return "fahrzeug";
  /* Die groben KI-Kategorien auf den feinen Katalog abbilden */
  var karte={strom:"strom",gas:"gas",wasser:"wasser",internet:"internet",mobilfunk:"mobilfunk",
    streaming:"streaming_video",bank:"girokonto",kfz:"kfz_vers",wohnen:"miete",
    mitgliedschaft:"verein",versicherung:"vers_sonst",gesundheit:"kranken"};
  var grob=karte[ext.kategorie]||"sonstiges";
  var ki=(ext.art&&ext.art!=="sonstiges"&&ARTEN[ext.art])?ext.art:null;
  if(ki&&!artUngenau(ki))return ki;
  var fein=stichwortArt(artText((ext.produkt||"")+" "+(ext.titel||"")))||stichwortArt(artText(ext.anbieter));
  if(fein)return fein;
  var basis=ki||grob;
  if(artUngenau(basis)){
    var ausText=stichwortArt(artText(ext.zusammenfassung));
    if(ausText)return ausText;
  }
  return ARTEN[basis]?basis:"sonstiges";
}
/* Passt das zu einem bestehenden Vertrag? */
/* Liefert {c, grund}: grund "nummer" (Kunden-/Vertragsnummer gleich) oder "name" (Anbieter + Art).
   Bei Namen gewinnt die genaue Art vor der Gruppe – Telekom-Mobilfunk-Rechnung → Mobilfunk-, nicht Internetvertrag. */
function findeVertragMitGrund(ext){
  if(!ext)return null;
  var nr=CONTRACTS.find(function(c){return nummerGleich(c.kundennummer,ext.kundennummer)||nummerGleich(c.vertragsnummer,ext.vertragsnummer);});
  if(nr)return {c:nr,grund:"nummer"};
  var ab=(ext.anbieter||"").trim().toLowerCase();
  if(!ab)return null;
  var art=artAusExtrakt(ext);
  var kandidaten=CONTRACTS.filter(function(c){
    var ca=(c.anbieter||"").trim().toLowerCase();
    if(!ca)return false;
    var passt=ca===ab||anbieterGleich(ca,ab)===true;
    return passt&&(c.art===art||artInfo(c.art).g===artInfo(art).g);
  });
  var genau=kandidaten.find(function(c){return c.art===art;})||kandidaten[0];
  return genau?{c:genau,grund:"name"}:null;
}
function artFuerDok(d){var z=d&&ZIEL_ART_DOK[d.id];return z&&ARTEN[z]?z:artAusExtrakt((d&&d.extracted)||{});}
/* ---- Zuordnungs-Vorschläge ----
   Was zusammengehört (gleiche Vertrags- oder Kundennummer, sonst gleicher Anbieter bei gleicher Art), wird ein Vorschlag:
   passt ein Vertrag → zuordnen, sonst → neuer Vertrag aus den Dokumenten. Bestätigt wird mit einem Tipp. */
function dokGewicht(d){var g={vertrag:0,police:1,fahrzeugschein:2,rechnung:3,preisaenderung:4,kuendigung:5,schreiben:6}[d.doc_type];return g==null?9:g;}
function extZusammen(docs){
  var e={};
  docs.forEach(function(d){var x=d.extracted||{};Object.keys(x).forEach(function(k){
    if(k==="details"&&x[k]&&typeof x[k]==="object"){
      e.details=e.details||{};Object.keys(x[k]).forEach(function(j){if(leerWert(e.details[j])&&!leerWert(x[k][j]))e.details[j]=x[k][j];});return;
    }
    if(leerWert(e[k])&&!leerWert(x[k]))e[k]=x[k];
  });});
  return e;
}
/* IDs (mit Komma getrennt) → Dokumente, das aussagekräftigste zuerst (Vertrag/Police vor Rechnung) */
function dokGruppe(ids){
  var docs=String(ids||"").split(",").map(function(id){return dokById(id);}).filter(Boolean);
  docs.sort(function(a,b){return dokGewicht(a)-dokGewicht(b);});
  return docs.length?{docs:docs,ext:extZusammen(docs)}:null;
}
function gleicherVorgang(a,b){
  if(nummerGleich(a.vertragsnummer,b.vertragsnummer)||nummerGleich(a.kundennummer,b.kundennummer))return true;
  return anbieterGleich(a.anbieter,b.anbieter)===true;
}
/* Neu anlegen nur, wo die Unterlagen nach Vertrag aussehen – ein Befund oder Bescheid bleibt einfach abgelegt */
/* Bestätigung eines (neuen) Vertrags – die KI nennt sie oft „Schreiben“. Nur lange Wortstämme, keine Teilwörter. */
function istVertragsBestaetigung(d){
  var ext=d.extracted||{},s=artText([d.titel,d.filename,ext.titel,ext.produkt].filter(Boolean).join(" "));
  return /(auftrags|vertrags|tarif|bestell|wechsel)bestaetigung|vertragszusammenfassung|auftragseingang/.test(s);
}
function dokTaugtFuerVertrag(d,art){
  var ext=d.extracted||{},dt=d.doc_type;
  if(ext.istMedizin||art==="sonstiges")return false;
  if(ZIEL_ART_DOK[d.id]||artInfo(art).kein_anbieter)return true;   /* gewählte Art; Ausweise: das Dokument IST der Eintrag */
  if(dt==="vertrag"||dt==="police"||dt==="fahrzeugschein")return true;
  if(ext.kategorie==="gesundheit")return false;                      /* Arztrechnung, Befund */
  if((dt==="schreiben"||dt==="sonstiges")&&istVertragsBestaetigung(d))return true;
  return dt==="rechnung"||dt==="preisaenderung"||dt==="kuendigung";
}
function zuordnungsVorschlaege(docs){
  var gruppen=[];
  (docs||[]).forEach(function(d){
    if(!d||hatVertrag(d)||d.nk_id||nkSicher(d)||istMed(d)||d.ki_pending||!d.extracted)return;   /* Nebenkosten gehören in die Abrechnung, nicht in einen Vertrag */
    var art=artFuerDok(d);
    var g=gruppen.find(function(x){return x.art===art&&x.docs.some(function(y){return gleicherVorgang(y.extracted||{},d.extracted);});});
    var rp=!g&&rueckseitePartner(d);
    if(rp){var teile=[rp.vorne].concat(rp.seiten).filter(function(x){return x!==d;});g=gruppen.find(function(x){return x.docs.some(function(y){return teile.indexOf(y)>=0;});});}
    if(g)g.docs.push(d);else gruppen.push({art:art,docs:[d]});
  });
  gruppen.forEach(function(g){
    g.docs.sort(function(a,b){return dokGewicht(a)-dokGewicht(b);});
    g.ext=extZusammen(g.docs);
    var fund=null;g.docs.some(function(d){fund=findeVertragMitGrund(d.extracted);return !!fund;});
    g.c=fund?fund.c:null;g.grund=fund?fund.grund:null;
  });
  return gruppen.filter(function(g){return g.c||g.docs.some(function(d){return dokTaugtFuerVertrag(d,g.art);});});
}
function vorschlagKarte(g){
  var ids=g.docs.map(function(d){return d.id;}).join(","),a=artInfo(g.c?(g.c.art||"sonstiges"):g.art);
  var typen=g.docs.filter(function(d){return d.doc_type!=="sonstiges";}).map(function(d){return dtInfo(d.doc_type).label;}).filter(function(x,i,l){return l.indexOf(x)===i;}).join(", ");
  var unten=tn(g.docs.length,"{0} Dokument","{0} Dokumente")+(typen?" · "+typen:"");
  var anders='<button class="btn ghost sm" data-a="d-link" data-id="'+ids+'">'+t("Anders zuordnen")+'</button>';
  if(g.c)return '<div class="sug info"><span class="si">'+ic("link")+'</span><div class="sb2">'+
      '<div class="st">'+tf("Passt zu „{0}“",esc(g.c.anbieter||a.label))+' · '+esc(a.label)+'</div>'+
      '<div class="sx">'+esc(unten)+' · '+(g.grund==="nummer"?t("Kunden- oder Vertragsnummer stimmen überein."):t("Anbieter und Vertragsart passen."))+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="zv-link" data-id="'+ids+'" data-cid="'+g.c.id+'">'+ic("link")+' '+t("Zuordnen")+'</button>'+anders+'</div>'+
    '</div></div>';
  var name=a.kein_anbieter?personNameAusExt(g.ext):String(g.ext.anbieter||"");
  var rp=g.docs.length>=2?rueckseitePartner(g.docs[0]):null,rpAlle=rp?[rp.vorne].concat(rp.seiten):[];
  var paar=rp&&rpAlle.length===g.docs.length&&rpAlle.every(function(x){return g.docs.indexOf(x)>=0;})
    ?'<button class="btn ghost sm" data-a="rv-rueckseite" data-id="'+rp.vorne.id+'" data-k="'+rp.seiten.map(function(x){return x.id;}).join(",")+'">'+t(rp.schreiben?"Seiten zusammenführen":"Als Seite anhängen")+'</button>':"";
  return '<div class="sug info"><span class="si">'+sym(a.icon)+'</span><div class="sb2">'+
      '<div class="st">'+(a.kein_anbieter?tf("Neuer Eintrag: {0}",esc(a.label)):tf("Neuer Vertrag: {0}",esc(a.label)))+(name?' · '+esc(name):"")+'</div>'+
      '<div class="sx">'+esc(unten)+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="zv-neu" data-id="'+ids+'" data-k="'+esc(g.art)+'">'+ic("plus")+' '+t("Anlegen")+'</button>'+paar+anders+'</div>'+
    '</div></div>';
}
function vorschlagListe(docs,stil){
  var v=zuordnungsVorschlaege(docs);
  return v.length?'<div class="zv"'+(stil?' style="'+stil+'"':"")+'>'+v.map(vorschlagKarte).join("")+'</div>':"";
}
/* Vorschlag bestätigt: alle Dokumente an den Vertrag, danach der Abgleich mit dem wichtigsten */
async function vorschlagZuordnen(ids,cid){
  var g=dokGruppe(ids);if(!g||!vertragById(cid))return;
  try{
    for(var i=0;i<g.docs.length;i++){var r=await sb.from("documents").update({contract_id:cid}).eq("id",g.docs[i].id);if(r.error)throw r.error;}
    await ladeDaten();
    var ergV=await vertragErgaenzen(cid,g.docs.map(function(d){return d.id;}));if(ergV.length)await ladeDaten();
    REVIEW=dokById(g.docs[0].id);REVIEW_WAHL=null;REVIEW_TROTZDEM=false;
    toastOk(ergaenztText(ergV,tn(g.docs.length,"Dokument zugeordnet","{0} Dokumente zugeordnet")));
    if(REVIEW){go("#/neu");window.scrollTo(0,0);}else render();
  }catch(e){toast(t("Zuordnen fehlgeschlagen")+": "+errMsg(e),true);await ladeDaten();render();}
}
/* Auswahl im Abgleich (Schlüssel → übernehmen?) und „trotzdem hier“ bei fremdem Anbieter */
var REVIEW_WAHL=null,REVIEW_TROTZDEM=false;
function reviewKarte(){
  var d=REVIEW;if(!d)return "";
  var ext=d.extracted||{};
  if(istMed(d))return medReviewKarte(d);
  var c=hatVertrag(d)?vertragById(d.contract_id):null;
  var nrFund=!c?findeVertragMitGrund(ext):null;
  var art=c?(c.art||"sonstiges"):(nrFund&&nrFund.grund==="nummer"?(nrFund.c.art||"sonstiges"):artFuerDok(d)),a=artInfo(art),ty=dtInfo(d.doc_type);
  var wichtig=aiExt(d,"wichtig"),hinweise=aiExt(d,"hinweise");
  var kopf='<section class="card">'+
    '<div class="sug good"><span class="si">'+ic("sparkles")+'</span><div class="sb2">'+
      '<div class="st">'+esc(docTitel(d))+'</div>'+
      '<div class="sx">'+sym(ty.icon)+' '+ty.label+' · '+sym(a.icon)+' '+esc(a.label)+
        (ext.anbieter?' · '+esc(ext.anbieter):"")+(d.seiten>1?' · '+tn(d.seiten,"{0} Seite","{0} Seiten"):"")+'</div>'+
    '</div></div>'+
    (aiVal(d,"zusammenfassung")?'<p style="margin:14px 0 0">'+esc(aiVal(d,"zusammenfassung"))+'</p>':"")+
    (Array.isArray(wichtig)&&wichtig.length
      ?'<ul class="hint" style="margin:10px 0 0;padding-left:20px">'+wichtig.map(function(w){return '<li>'+esc(w)+'</li>';}).join("")+'</ul>':"")+
    (hinweise?'<div class="sug info" style="margin-top:12px"><span class="si">'+ic("info")+'</span><div class="sb2"><div class="sx">'+esc(hinweise)+'</div></div></div>':"")+
    (nkVerdacht(d)?'<div class="sug info" style="margin-top:12px"><span class="si">'+sym("beleg_haus")+'</span><div class="sb2"><div class="st">'+t("Sieht nach einer Nebenkostenabrechnung aus")+'</div>'+
      '<div class="sx">'+t("Dann liest All-Home jede Position aus, vergleicht mit den Vorjahren und prüft Fristen und Heizkosten.")+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="nk-aus-dok" data-id="'+d.id+'">'+t("Als Nebenkostenabrechnung auswerten")+'</button></div></div></div>':"")+
    reviewPersonHtml(d)+rueckseiteHtml(d,"rv-rueckseite");
  /* Schon einem Vertrag zugeordnet (Scan am Vertrag oder eben gewählt) → abgleichen */
  if(c){
    if(!REVIEW_TROTZDEM&&!anbieterPasst(c,ext))
      return kopf+'<div class="sug warn" style="margin-top:12px"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
          '<div class="st">'+tf("Das Dokument scheint von „{0}“ zu sein, der Vertrag ist bei „{1}“.",esc(ext.anbieter||""),esc(c.anbieter||""))+'</div>'+
          '<div class="sx">'+t("Bitte prüfen, bevor etwas übernommen wird.")+'</div></div></div>'+
        '<div class="factions" style="margin-top:16px">'+
          '<button class="btn" data-a="rv-anders">'+ic("link")+' '+t("Anderem Vertrag zuordnen")+'</button>'+
          '<button class="btn ghost" data-a="rv-neu" data-k="'+artFuerDok(d)+'">'+ic("plus")+' '+t("Neuen Vertrag anlegen")+'</button>'+
          '<button class="btn ghost" data-a="rv-trotzdem">'+tf("Trotzdem bei „{0}“ lassen",esc(c.anbieter||artInfo(c.art).label))+'</button>'+
        '</div></section>';
    return kopf+'</section>'+abgleichKarte(c,ext);
  }
  var fund=findeVertragMitGrund(ext),treffer=fund&&fund.c;
  return kopf+
    (treffer?'<div class="sug info" style="margin-top:12px"><span class="si">'+ic("link")+'</span><div class="sb2">'+
      '<div class="st">'+tf("Passt zu „{0}“",esc(treffer.anbieter||""))+' · '+esc(artInfo(treffer.art||"sonstiges").label)+'</div>'+
      '<div class="sx">'+(fund.grund==="nummer"?t("Kunden- oder Vertragsnummer stimmen überein."):t("Anbieter und Vertragsart passen."))+'</div></div></div>':"")+
    '<div class="factions" style="margin-top:16px">'+
      (treffer?'<button class="btn" data-a="rv-link" data-id="'+treffer.id+'">'+ic("link")+' '+tf("Zu „{0}“ zuordnen",esc(treffer.anbieter||""))+'</button>':"")+
      '<button class="btn'+(treffer?" ghost":"")+'" data-a="rv-neu" data-k="'+art+'">'+ic("plus")+' '+t("Neuen Vertrag anlegen")+'</button>'+
      (CONTRACTS.length?'<button class="btn ghost" data-a="rv-anders">'+ic("link")+' '+t("Einem Vertrag zuordnen")+'</button>':"")+
      '<button class="btn ghost" data-a="rv-archiv">'+t("Nur ablegen")+'</button>'+
    '</div>'+
  '</section>';
}
/* Gehört das Dokument zu diesem Vertrag? Nummern oder Namenskern müssen passen. */
/* Kern eines Firmennamens: Rechtsformen und Füllwörter fallen weg; Allerweltswörter („Allgemeine“, „Deutsche“,
   „Bank“, „Stadtwerke“) nur, solange danach noch etwas übrig bleibt – sonst wäre „Deutsche Bank“ leer. */
function anbieterKern(s){
  var form={gmbh:1,ag:1,se:1,kg:1,kgaa:1,co:1,ohg:1,mbh:1,ug:1,ev:1,e:1,v:1,und:1,der:1,die:1,das:1,aktiengesellschaft:1,gesellschaft:1,
    niederlassung:1,filiale:1,zweigniederlassung:1};
  var allerwelt={deutschland:1,germany:1,versicherung:1,versicherungen:1,versicherungs:1,bank:1,allgemeine:1,gruppe:1,group:1,
    holding:1,service:1,services:1,international:1,deutsche:1,stadtwerke:1,energie:1,vertrieb:1,kundenservice:1};
  var alle=String(s||"").toLowerCase().replace(/[.,&+()\/"'„“\-]/g," ").split(/\s+/).filter(function(w){return w&&!form[w];});
  var kern=alle.filter(function(w){return !allerwelt[w];});
  return kern.length?kern:alle;
}
function nummerGleich(a,b){
  a=String(a||"").replace(/[\s\/.\-]/g,"").toLowerCase();b=String(b||"").replace(/[\s\/.\-]/g,"").toLowerCase();
  return !!a&&a===b;
}
/* Gleicher Anbieter? true/false, null = nicht feststellbar (ein Name fehlt).
   Ganze Namen oder Wortanfänge zählen, keine Teilwörter: „AXA“ ≠ „Taxadvisor“, „E.ON“ ≠ „Leonberg“,
   aber „1&1“ = „1&1 Telecom“ und „Telekom Deutschland“ = „Deutsche Telekom“. */
function anbieterGleich(x,y){
  var a=anbieterKern(x),b=anbieterKern(y);
  if(!a.length||!b.length)return null;
  var ka=a.join(""),kb=b.join("");
  if(ka===kb||(Math.min(ka.length,kb.length)>=2&&(ka.indexOf(kb)===0||kb.indexOf(ka)===0)))return true;
  return a.some(function(w){return w.length>=3&&b.some(function(v){return v.length>=3&&(v.indexOf(w)===0||w.indexOf(v)===0);});});
}
function anbieterPasst(c,ext){
  if(!c||!ext||artInfo(c.art||"sonstiges").kein_anbieter)return true;
  if(nummerGleich(c.kundennummer,ext.kundennummer)||nummerGleich(c.vertragsnummer,ext.vertragsnummer))return true;
  return anbieterGleich(c.anbieter,ext.anbieter)!==false;
}
/* ---- Abgleich: was die KI gelesen hat ↔ was im Vertrag steht ----
   Leere Felder sind vorab angehakt, Abweichungen nicht – ein Lesefehler soll
   nie unbemerkt einen richtigen Wert überschreiben. */
function leerWert(v){return v==null||v==="";}
/* Nummern und Kennzeichen: Schreibweise egal („9430 8559“ = „94308559“, „FB SK 1990“ = „FB-SK 1990“) */
var ABGLEICH_KOMPAKT={kundennummer:1,vertragsnummer:1,kennzeichen:1,fin:1,hsn:1,tsn:1,iban:1,zaehlernummer:1,rufnummer:1,mitgliedsnummer:1};
function kompakt(v){return String(v==null?"":v).toUpperCase().replace(/[\s\-\/.]/g,"");}
function wertGleich(a,b,feld){
  if(leerWert(a)&&leerWert(b))return true;
  if(feld&&ABGLEICH_KOMPAKT[feld])return kompakt(a)===kompakt(b);
  var na=numOrNull(a),nb=numOrNull(b);
  if((typeof a==="number"||typeof b==="number")&&na!=null&&nb!=null)return Math.abs(na-nb)<0.005;
  return String(a==null?"":a).replace(/\s+/g," ").trim().toLowerCase()===String(b==null?"":b).replace(/\s+/g," ").trim().toLowerCase();
}
function feldText(f,v){
  if(leerWert(v))return "";
  if(f.t==="date")return fmtDate(v);
  if(f.t==="eur")return eur(numOrNull(v));
  if(f.t==="num"&&numOrNull(v)!=null)return num(numOrNull(v),3);
  return String(v);
}
function abgleichZeilen(c,ext){
  var art=c.art||"sonstiges",ap=artProfil(art),z=[];
  function zeile(k,label,alt,neu,altTxt,neuTxt,spalten,details){
    if(leerWert(neu)||wertGleich(alt,neu,k.replace(/^d_/,"")))return;
    z.push({k:k,label:label,alt:altTxt!=null?altTxt:(leerWert(alt)?"":String(alt)),neu:neuTxt!=null?neuTxt:String(neu),
            an:leerWert(alt),spalten:spalten||null,details:details||null});
  }
  function monate(v){var n=numOrNull(v);return n==null?null:n;}
  function monTxt(v){return v==null?"":(v===0?t("keine"):tn(v,"{0} Monat","{0} Monate"));}
  /* Anbieter nur, wenn der Vertrag noch keinen hat – „Telekom“ gegen „Telekom Deutschland GmbH“ wäre nur Rauschen,
     und ein wirklich anderer Anbieter löst vorher die Warnung aus */
  if(!artInfo(art).kein_anbieter&&ext.anbieter&&leerWert(c.anbieter))zeile("anbieter",t(ap.al),c.anbieter,ext.anbieter,null,null,{anbieter:String(ext.anbieter).trim()});
  if(grundfeld(art,"produkt"))zeile("produkt",t("Tarif / Produkt"),c.produkt,ext.produkt,null,null,{produkt:ext.produkt});
  if(grundfeld(art,"kundennummer"))zeile("kundennummer",t("Kundennummer"),c.kundennummer,ext.kundennummer,null,null,{kundennummer:ext.kundennummer});
  if(grundfeld(art,"vertragsnummer")){
    zeile("vertragsnummer",t(ap.vn),c.vertragsnummer,ext.vertragsnummer,null,null,{vertragsnummer:ext.vertragsnummer});
    /* Vor butler-extract v22 stand bei Rechnungen oft die Rechnungsnummer hier – dann nicht vorab anhaken */
    var lz=z[z.length-1];if(lz&&lz.k==="vertragsnummer"&&ext.docType==="rechnung"&&!("rechnungsnummer" in ext))lz.an=false;
  }
  if(grundfeld(art,"beginn")&&/^\d{4}-\d{2}-\d{2}$/.test(String(ext.vertragsstart||"")))
    zeile("beginn",t("Vertragsbeginn"),c.vertragsstart,ext.vertragsstart,leerWert(c.vertragsstart)?"":fmtDate(c.vertragsstart),fmtDate(ext.vertragsstart),{vertragsstart:ext.vertragsstart});
  var ml=monate(ext.mindestlaufzeitMonate),kf=monate(ext.kuendigungsfristMonate),vl=monate(ext.verlaengerungMonate);
  if(grundfeld(art,"ml")&&ml!=null)zeile("ml",t("Mindestlaufzeit"),c.mindestlaufzeit_monate,ml,monTxt(c.mindestlaufzeit_monate),monTxt(ml),{mindestlaufzeit_monate:Math.round(ml)});
  if(grundfeld(art,"kf")&&kf!=null)zeile("kf",t("Kündigungsfrist"),c.kuendigungsfrist_monate,kf,monTxt(c.kuendigungsfrist_monate),monTxt(kf),{kuendigungsfrist_monate:kf});
  if(grundfeld(art,"vl")&&vl!=null)zeile("vl",t("Verlängerung"),c.verlaengerung_monate,vl,monTxt(c.verlaengerung_monate),monTxt(vl),{verlaengerung_monate:Math.round(vl)});
  var k=numOrNull(ext.kosten);
  if(grundfeld(art,"kosten")&&k!=null){
    var iv=(ext.kostenIntervall&&INTERVALL_LABEL[ext.kostenIntervall])?ext.kostenIntervall:(c.kosten_intervall||ap.iv||"monatlich");
    var altIv=c.kosten_intervall||"monatlich";
    if(!(wertGleich(c.kosten,k)&&altIv===iv)){
      var teurer=c.kosten!=null&&INTERVALL[iv]&&INTERVALL[altIv]&&(k/INTERVALL[iv])>(Number(c.kosten)/INTERVALL[altIv])+0.004;
      z.push({k:"kosten",label:t(ap.kl).replace(/\s*\(€\)$/,""),alt:c.kosten==null?"":eur(Number(c.kosten))+" "+t(INTERVALL_LABEL[altIv]),
        neu:eur(k)+" "+t(INTERVALL_LABEL[iv]),an:c.kosten==null,spalten:{kosten:k,kosten_intervall:iv},teurer:teurer});
    }
  }
  var det=detailsAusExtrakt(ext,art),vorher=c.details||{};
  artFelder(art).forEach(function(f){
    if(det[f.k]==null)return;
    var d1={};d1[f.k]=det[f.k];
    zeile("d_"+f.k,f.l,vorher[f.k],det[f.k],feldText(f,vorher[f.k]),feldText(f,det[f.k]),null,d1);
  });
  return z;
}
function abgleichAktuell(d,c,ext){
  if(!d||!c||!/^(preisaenderung|vertrag|police)$/.test((ext&&ext.docType)||""))return false;
  var dd=docDatum(d)||"";
  /* nur Dokumente, die Konditionen festlegen – eine spätere Rechnung ändert keinen Preis */
  return !DOCS.some(function(x){return x.id!==d.id&&x.contract_id===c.id&&/^(preisaenderung|vertrag|police)$/.test((x.extracted&&x.extracted.docType)||"")&&(docDatum(x)||"")>dd;});
}
function abgleichKarte(c,ext){
  var zeilen=abgleichZeilen(c,ext),name=esc(c.anbieter||artInfo(c.art).label);
  /* Ist das Dokument die neueste Preisänderung/Police/Vertragsfassung, gilt sie: Abweichungen vorab anhaken (bestätigt wird trotzdem) */
  if(REVIEW_WAHL==null){var akt=abgleichAktuell(REVIEW,c,ext);REVIEW_WAHL={};zeilen.forEach(function(z){REVIEW_WAHL[z.k]=z.an||(akt&&z.k!=="anbieter");});}
  if(!zeilen.length)return '<div class="sect">'+tf("Abgleich mit „{0}“",name)+'</div><section class="card">'+
    '<div class="sug good"><span class="si">'+ic("check")+'</span><div class="sb2"><div class="st">'+t("Alles stimmt mit dem Vertrag überein.")+'</div></div></div>'+
    '<div class="factions"><button class="btn" data-a="rv-fertig">'+t("Zum Vertrag")+'</button></div></section>';
  var n=zeilen.filter(function(z){return REVIEW_WAHL[z.k];}).length,teurer=zeilen.some(function(z){return z.teurer;});
  return '<div class="sect">'+tf("Abgleich mit „{0}“",name)+'</div><section class="card">'+
    '<p class="hint" style="margin:0 0 10px">'+t("Angehakt wird übernommen. Abweichende Werte bitte prüfen.")+'</p>'+
    '<div class="abgl">'+zeilen.map(function(z){
      var an=!!REVIEW_WAHL[z.k];
      return '<button class="abz'+(an?" an":"")+'" data-a="ab-zeile" data-k="'+esc(z.k)+'" role="checkbox" aria-checked="'+an+'">'+
        '<span class="wbox">'+(an?ic("check",16):"")+'</span>'+
        '<span class="abt"><span class="abl">'+esc(z.label)+'</span>'+
        '<span class="abw">'+(z.alt?'<s>'+esc(z.alt)+'</s> → ':'')+'<b>'+esc(z.neu)+'</b></span></span></button>';
    }).join("")+'</div>'+
    (teurer?'<div class="sug warn" style="margin-top:12px"><span class="si">'+ic("alert")+'</span><div class="sb2"><div class="st">'+t("Der Preis steigt")+'</div>'+
      '<div class="sx">'+t("Bei einer Preiserhöhung besteht oft ein Sonderkündigungsrecht – meist 4 Wochen ab Zugang des Schreibens.")+'</div></div></div>':"")+
    '<div class="factions">'+
      '<button class="btn" data-a="rv-uebernehmen"'+(n?"":" disabled")+'>'+ic("check")+' '+(n?tn(n,"{0} Angabe übernehmen","{0} Angaben übernehmen"):t("Nichts angehakt"))+'</button>'+
      '<button class="btn ghost" data-a="rv-fertig">'+t("Nichts übernehmen")+'</button>'+
    '</div></section>';
}
async function abgleichUebernehmen(){
  var d=REVIEW;if(!d)return;
  var c=hatVertrag(d)?vertragById(d.contract_id):null;if(!c)return;
  var upd={},det=null;
  abgleichZeilen(c,d.extracted||{}).forEach(function(z){
    if(!REVIEW_WAHL||!REVIEW_WAHL[z.k])return;
    if(z.spalten)Object.keys(z.spalten).forEach(function(k){upd[k]=z.spalten[k];});
    if(z.details){det=det||Object.assign({},c.details||{});Object.keys(z.details).forEach(function(k){det[k]=z.details[k];});}
  });
  /* Neuer Preis laut Schreiben: den alten merken (nur, wenn es das neueste mit Konditionen ist) */
  if("kosten" in upd&&abgleichAktuell(d,c,d.extracted||{})){
    var dp=preisMerken(c,det||c.details,upd.kosten,upd.kosten_intervall,preisAb(d)||isoOderNull(docDatum(d))||todayISO());
    if((dp.preise||[]).length>preisListe(c).length)det=dp;
  }
  if(det)upd.details=det;
  if(!Object.keys(upd).length){abgleichFertig();return;}
  try{
    var r=await sb.from("contracts").update(upd).eq("id",c.id).select("id");
    geschrieben(r,t("Es wurde nichts geändert – fehlende Berechtigung?"));
    await ladeDaten();toastOk(t("Übernommen"));abgleichFertig();
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Was die zugeordneten Dokumente zu LEEREN Feldern des Vertrags beitragen – neueste Angabe zuerst, nie überschreiben.
   Abweichende Werte bleiben dem Abgleich (zum Abhaken); Dokumente eines anderen Anbieters zählen nicht. */
function ergaenzungPlan(c,ids){
  var stand=Object.assign({},c,{details:Object.assign({},c.details||{})}),upd={},zeilen=[];
  DOCS.filter(function(d){return ids.indexOf(d.id)>=0&&d.contract_id===c.id&&d.extracted&&!istMed(d)&&!d.extracted.istMedizin;})
    .sort(function(a,b){var x=docDatum(a)||"",y=docDatum(b)||"";return x===y?0:(x<y?1:-1);})
    .forEach(function(d){
      if(!anbieterPasst(c,d.extracted))return;
      abgleichZeilen(stand,d.extracted).forEach(function(z){
        if(!z.an)return;
        if(z.spalten)Object.keys(z.spalten).forEach(function(k){upd[k]=z.spalten[k];stand[k]=z.spalten[k];});
        if(z.details){Object.keys(z.details).forEach(function(k){stand.details[k]=z.details[k];});upd.details=stand.details;}
        zeilen.push({label:z.label,neu:z.neu});
      });
    });
  return {upd:upd,zeilen:zeilen};
}
/* Beim Zuordnen: leere Felder gleich füllen. Liefert die Namen der ergänzten Felder. */
async function vertragErgaenzen(cid,ids){
  var c=cid&&vertragById(cid);if(!c||!ids||!ids.length)return [];
  var p=ergaenzungPlan(c,ids);if(!p.zeilen.length)return [];
  try{
    var r=await sb.from("contracts").update(p.upd).eq("id",c.id).select("id");
    if(r.error||!r.data||!r.data.length)return [];
  }catch(e){return [];}
  return p.zeilen.map(function(z){return z.label;});
}
function ergaenztText(namen,grund){return namen.length?tf("{0} · ergänzt: {1}",grund,namen.join(", ")):grund;}
/* Knopf am Vertrag: Angaben aus allen zugeordneten Dokumenten übernehmen */
async function vertragAusDokumenten(id){
  var namen=await vertragErgaenzen(id,DOCS.filter(function(d){return d.contract_id===id;}).map(function(d){return d.id;}));
  await ladeDaten();render();
  toast(namen.length?tf("Ergänzt: {0}",namen.join(", ")):t("Nichts zu ergänzen"),false,null,!!namen.length);
}
function abgleichFertig(){
  var d=REVIEW,cid=d&&d.contract_id;
  REVIEW=null;REVIEW_WAHL=null;REVIEW_TROTZDEM=false;
  go(ablageZiel(d,cid&&vertragById(cid)?"#/vertrag?id="+cid:"#/dokumente"));
}
function importBericht(){
  return '<section class="card">'+
    (IMPORT.guthabenLeer?'<div class="sug bad"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
      '<div class="st">'+t("KI-Guthaben aufgebraucht")+'</div>'+
      '<div class="sx">'+t("Die Dokumente sind gespeichert, die Analyse lässt sich später nachholen.")+'</div></div></div>':"")+
    '<div class="dlist">'+IMPORT.ergebnisse.map(function(r){
      var dz=r.docId?dokById(r.docId):null,nz=dz&&dz.nk_id?nkById(dz.nk_id):null,cz=!nz&&dz&&hatVertrag(dz)?vertragById(dz.contract_id):null;
      return '<div class="drow3"><span class="di">'+sym(nz?"beleg_haus":(cz?"link":r.icon))+'</span>'+
        '<span class="db"><span class="dn">'+esc(r.name)+'</span>'+
        '<span class="dm"><span>'+(nz?"→ "+esc(tf("Nebenkosten {0}",nkLabel(nz))):(cz?"→ "+esc(cz.anbieter||artInfo(cz.art||"sonstiges").label):esc(r.text)))+'</span></span></span>'+
        (r.docId?'<button class="lnk" data-a="d-open" data-id="'+r.docId+'">'+t("ansehen")+'</button>':"")+'</div>';
    }).join("")+'</div>'+
    vorschlagListe(IMPORT.ergebnisse.map(function(r){return r.docId?dokById(r.docId):null;}),"margin-top:14px")+
    '<div class="factions" style="margin-top:14px">'+
      '<button class="btn" data-a="imp-mehr">'+ic("plus")+' '+t("Weitere hochladen")+'</button>'+
      '<button class="btn ghost" data-a="imp-fertig">'+t("Fertig")+'</button>'+
    '</div></section>';
}

/* ================= Dokument ansehen ================= */
/* ================= Dokument-Blatt (1.27.0) =================
   Oben Vorschau und Name, „Öffnen“ als einziger großer Knopf, darunter eine Symbolleiste,
   Löschen abgesetzt am Ende. */
async function dokumentOeffnen(id){
  var d=dokById(id);
  if(!d)return;
  if(istMed(d)){go("#/gesundheit?doc="+id);return;}
  /* Fehlt die Fassung in der aktiven Sprache, im Hintergrund nachholen */
  uebersetzeDok(id).then(function(ok){if(ok)render();});
  var ext=d.extracted||{},ty=dtInfo(d.doc_type);
  var c=d.contract_id?vertragById(d.contract_id):null,nz=d.nk_id?nkById(d.nk_id):null,rt=route();
  var wichtig=aiExt(d,"wichtig"),hinweise=aiExt(d,"hinweise");
  var n=dokSeiten(d),wo=[];
  if(nz){var nkTxt=esc(tf("Abrechnung {0}",nkLabel(nz)));wo.push(rt.name==="nebenkosten"&&rt.params.id===nz.id?nkTxt:'<a class="mlink" href="#/nebenkosten?id='+esc(nz.id)+'">'+nkTxt+'</a>');}
  if(c)wo.push(esc(c.anbieter||artInfo(c.art).label));
  var meta=[ty.label,fmtDate(d.doc_date||tsTag(d.created_at)),n>1?tn(n,"{0} Seite","{0} Seiten"):""].filter(Boolean).join(" · ");
  openModal('<div class="dkopf">'+vorschauHtml(d)+
      '<div class="dkt"><h2 class="mhead">'+esc(docTitel(d))+'</h2>'+
        '<div class="dkm">'+escPunkt(meta)+'</div>'+
        '<div class="dkm">'+(wo.length?wo.join(" · "):istNkDok(d)?t("noch nicht erfasst"):t("nicht zugeordnet"))+'</div>'+
      '</div></div>'+
    '<button class="btn full lg" type="button" data-a="d-view" data-id="'+esc(d.id)+'">'+ic("doc")+' '+t("Öffnen")+'</button>'+
    dokLeiste(d,{zuordnen:!c&&!nz,neuLesen:!!(d.extracted&&!d.nk_id)})+
    (kiFehlt(d)&&!d.ohne_ki?'<div class="sug bad"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
      '<div class="st">'+t("Noch nicht ausgelesen")+'</div><div class="sx">'+t("Die KI war beim Hochladen nicht verfügbar.")+'</div>'+
      '<div class="sa"><button class="btn" data-a="'+(d.doc_type==="nebenkosten"?"nk-aus-dok":"d-reanalyze")+'" data-id="'+d.id+'">'+ic("sparkles")+' '+t("Jetzt lesen")+'</button></div>'+
    '</div></div>':"")+
    (d.ohne_ki&&!d.ki_pending?'<div class="sug info"><span class="si">'+ic("info")+'</span><div class="sb2">'+
      '<div class="st">'+t("Ohne KI abgelegt")+'</div><div class="sx">'+t("Auslesen lässt sich jederzeit nachholen.")+'</div>'+
      /* Nebenkosten-Dokumente liest die Nebenkosten-Auslesung (Positionen), nicht die allgemeine */
      '<div class="sa"><button class="btn" data-a="'+(d.doc_type==="nebenkosten"?"nk-aus-dok":"d-reanalyze")+'" data-id="'+d.id+'">'+ic("sparkles")+' '+t("Jetzt lesen")+'</button></div>'+
    '</div></div>':"")+
    (aiVal(d,"zusammenfassung")?'<p>'+esc(aiVal(d,"zusammenfassung"))+'</p>':"")+
    (Array.isArray(wichtig)&&wichtig.length?'<ul class="hint" style="padding-left:20px">'+wichtig.map(function(w){return '<li>'+esc(w)+'</li>';}).join("")+'</ul>':"")+
    (hinweise?'<div class="sug info"><span class="si">'+ic("info")+'</span><div class="sb2"><div class="sx">'+esc(hinweise)+'</div></div></div>':"")+
    rueckseiteHtml(d,"d-rueckseite")+
    '<div class="kvl">'+
      (d.person_id&&personById(d.person_id)?kv(t("Person"),esc(personName(d.person_id))):"")+
      (dokBetragTxt(d)?kv(ext.betrag==null?t(artProfil(ext.art||(c&&c.art)||"sonstiges").kl).replace(/\s*\(€\)$/,""):t("Betrag"),dokBetragTxt(d)):"")+
      (ext.kundennummer?kv(t("Kundennummer"),esc(ext.kundennummer)):"")+
      (ext.vertragsnummer?kv(t("Vertragsnummer"),esc(ext.vertragsnummer)):"")+
      kv(t("Datei"),esc(d.filename||"–"))+
    '</div>'+
    '<div class="dfuss"><button class="opt rot" type="button" data-a="d-del" data-id="'+esc(d.id)+'">'+ic("trash")+' '+t("Löschen")+'</button></div>'+
    blattZu());
  vorschauLaden(d);
}
/* Seitenzahl: aus dem Auslesen oder aus mehreren Bildseiten */
function dokSeiten(d){
  var bilder=dokPfade(d).length;
  return Math.max(Number(d.seiten)||0,bilder>1?bilder:0);
}
/* Symbolleiste im Dokument-Blatt und beim Arztdokument */
function dokLeiste(d,o){
  o=o||{};var k=[];
  if(d.storage_path)k.push(["d-laden","download",t("Laden"),t("Herunterladen")]);
  if(d.storage_path&&dateiTeilenMoeglich())k.push(["d-teilen","share",t("Teilen"),""]);
  k.push(["d-seiten","plus",t("Seiten"),t("Seiten hinzufügen")]);
  if(o.zuordnen)k.push(["d-link","link",t("Zuordnen"),""]);
  if(o.neuLesen)k.push(["d-neu-lesen","sparkles",t("Neu lesen"),""]);
  return '<div class="dleiste">'+k.map(function(x){
    return '<button class="dlk" type="button" data-a="'+x[0]+'" data-id="'+esc(d.id)+'"'+(x[3]?' aria-label="'+esc(x[3])+'"':"")+'>'+
      '<span class="dlki">'+ic(x[1],20)+'</span><span class="dlkt">'+esc(x[2])+'</span></button>';
  }).join("")+'</div>';
}
/* Teilen gibt es in der App (Androids Teilen-Blatt) und in Browsern, die Dateien teilen können */
var DATEI_TEILEN_OK=null;
function dateiTeilenMoeglich(){
  if(istApp()){var A=appP("AllHome");return !!(A&&A.dateiWeitergeben);}
  if(DATEI_TEILEN_OK===null){
    try{DATEI_TEILEN_OK=!!(navigator.share&&navigator.canShare&&navigator.canShare({files:[new File(["x"],"x.pdf",{type:"application/pdf"})]}));}
    catch(e){DATEI_TEILEN_OK=false;}
  }
  return DATEI_TEILEN_OK;
}
/* ---- Vorschau ----
   Bilder verkleinert, PDFs in der App über Androids PDF-Renderer (Seite 1), im Browser ein Platzhalter.
   Je Sitzung zwischengespeichert, höchstens 40 Vorschauen. */
var DVOR={},DVOR_REIHE=[];
function vorschauHtml(d){
  var v=DVOR[d.id];
  return '<button class="dvor" type="button" data-a="d-view" data-id="'+esc(d.id)+'" tabindex="-1" aria-hidden="true">'+
    (v?'<img src="'+esc(v)+'" alt="">'
      :'<span class="dvph"><i></i><i></i><i></i><i></i><i></i></span>'+(istPdfDok(d)?'<span class="dvtyp">PDF</span>':""))+
  '</button>';
}
function vorschauOffen(id){
  return Array.prototype.some.call(document.querySelectorAll("#modalBox .dvor"),function(e){return e.getAttribute("data-id")===id;});
}
function vorschauSetzen(id,url){
  if(DVOR[id]&&DVOR[id]!==url){try{URL.revokeObjectURL(DVOR[id]);}catch(e){}}
  DVOR[id]=url;
  DVOR_REIHE=DVOR_REIHE.filter(function(x){return x!==id;});DVOR_REIHE.push(id);
  while(DVOR_REIHE.length>40){
    var weg=DVOR_REIHE.shift();
    if(DVOR[weg]){try{URL.revokeObjectURL(DVOR[weg]);}catch(e){}}
    delete DVOR[weg];
  }
  Array.prototype.forEach.call(document.querySelectorAll("#modalBox .dvor"),function(e){
    if(e.getAttribute("data-id")===id)e.innerHTML='<img src="'+esc(url)+'" alt="">';
  });
}
async function vorschauLaden(d){
  if(!d||!d.storage_path||DVOR[d.id])return;
  try{
    if(istPdfDok(d)){
      var A=appP("AllHome");
      if(!istApp()||!A||!A.pdfOeffnen||!A.pdfSeite||!A.pdfSchliessen||APP_ANSICHT)return;
      var dl=await sb.storage.from(BUCKET).download(d.storage_path);
      if(dl.error||!dl.data||!vorschauOffen(d.id))return;
      var daten=await blobBase64(dl.data);
      /* Der Renderer hat nur einen Platz: Hat die Ansicht ihn inzwischen, nichts mehr anfassen */
      if(APP_ANSICHT||!vorschauOffen(d.id))return;
      await A.pdfOeffnen({daten:daten});
      if(APP_ANSICHT)return;
      var s=await A.pdfSeite({i:0,breite:240});
      if(APP_ANSICHT)return;
      try{await A.pdfSchliessen();}catch(e){}
      if(s&&s.daten)vorschauSetzen(d.id,URL.createObjectURL(base64Blob(s.daten,"image/jpeg")));
      return;
    }
    if(!/^image\/(jpe?g|png|webp)$/i.test(d.mime_type||"")&&!/\.(jpe?g|png|webp)$/i.test(d.storage_path))return;
    var dl2=await sb.storage.from(BUCKET).download(d.storage_path);
    if(dl2.error||!dl2.data||!vorschauOffen(d.id))return;
    var klein=await bildVerkleinern(dl2.data,240);
    if(klein)vorschauSetzen(d.id,URL.createObjectURL(klein));
  }catch(e){/* ohne Vorschau bleibt der Platzhalter */}
}
async function bildVerkleinern(blob,breite){
  var bmp=await createImageBitmap(blob);
  var f=Math.min(1,breite/bmp.width),c=document.createElement("canvas");
  c.width=Math.max(1,Math.round(bmp.width*f));c.height=Math.max(1,Math.round(bmp.height*f));
  var g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(bmp,0,0,c.width,c.height);
  if(bmp.close)bmp.close();
  return await new Promise(function(ok){c.toBlob(ok,"image/jpeg",0.85);});
}
async function dokumentAnzeigen(id){
  var d=dokById(id);if(!d)return;
  var pfade=dokPfade(d);
  if(pfade.length>1){bildBetrachter(d,pfade);return;}
  if(istApp()){appDokAnsicht(d);return;}
  try{
    var r=await sb.storage.from(BUCKET).createSignedUrl(d.storage_path,120);
    if(r.error)throw r.error;
    window.open(r.data.signedUrl,"_blank","noopener");
  }catch(e){toast(t("Konnte Dokument nicht öffnen")+": "+errMsg(e),true);}
}
/* Lokale Kopie: eine Datei so, wie sie abgelegt ist; mehrere Bildseiten als ein PDF.
   Im Browser über den Download des Browsers, in der App über „Speichern unter“. */
function ladeName(d,mime){
  var n=String(d.filename||docTitel(d)||"dokument").replace(/[\\/:*?"<>|\u0000-\u001f]+/g,"_").replace(/^[.\s]+/,"").trim().slice(0,120)||"dokument";
  var ext=mime==="application/pdf"?"pdf":mime==="image/png"?"png":mime==="image/webp"?"webp":/^image\/jpe?g$/.test(mime)?"jpg":"";
  if(!ext)return n;
  var hat=(n.match(/\.([a-z0-9]{2,5})$/i)||[])[1];
  if(hat&&(hat.toLowerCase()===ext||(ext==="jpg"&&/^jpe?g$/i.test(hat))))return n;
  return (/^(pdf|jpe?g|png|webp|heic|heif)$/i.test(hat||"")?n.replace(/\.[a-z0-9]+$/i,""):n)+"."+ext;
}
function ladeMime(d,blob){
  var m=String((blob&&blob.type)||"").split(";")[0].toLowerCase();
  if(m==="application/pdf"||/^image\//.test(m))return m;
  if(istPdfDok(d))return "application/pdf";
  return String(d.mime_type||m||"application/octet-stream").toLowerCase();
}
/* Die Datei eines Dokuments: eine Datei so, wie sie abgelegt ist; mehrere Bildseiten als ein PDF */
async function dokDatei(d){
  var pfade=dokPfade(d);
  if(pfade.length>1)return {blob:await seitenAlsPdf(pfade),name:ladeName(d,"application/pdf"),mime:"application/pdf"};
  var dl=await sb.storage.from(BUCKET).download(d.storage_path);
  if(dl.error||!dl.data)throw new Error(t("Datei konnte nicht geladen werden."));
  var mime=ladeMime(d,dl.data);
  return {blob:dl.data.type===mime?dl.data:new Blob([dl.data],{type:mime}),name:ladeName(d,mime),mime:mime};
}
async function dokumentHerunterladen(id){
  var d=dokById(id);if(!d||!d.storage_path)return;
  try{var x=await dokDatei(d);lade(x.blob,x.name);}
  catch(e){toast(t("Herunterladen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Teilen (1.27.0): in der App über Androids Teilen-Blatt, im Browser über das des Browsers.
   Verfällt die Erlaubnis des Tipps während des Ladens (Safari), bietet die Meldung „Teilen“ als neuen Tipp an. */
async function dokumentTeilen(id){
  var d=dokById(id);if(!d||!d.storage_path)return;
  try{await dateiTeilen(await dokDatei(d),docTitel(d));}
  catch(e){toast(t("Teilen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* x: {blob,name,mime} */
async function dateiTeilen(x,titel){
  try{
    if(istApp()){await appWeitergeben(x.blob,x.name,"teilen");return;}
    var f=new File([x.blob],x.name,{type:x.mime});
    if(!(navigator.share&&navigator.canShare&&navigator.canShare({files:[f]}))){
      lade(x.blob,x.name);toast(t("Teilen geht hier nicht – die Datei wurde heruntergeladen."));return;
    }
    var teile=function(){return navigator.share({files:[f],title:titel});};
    try{await teile();}
    catch(e){
      if(e&&e.name==="AbortError")return;
      if(e&&e.name==="NotAllowedError"){toast(t("Die Datei ist bereit."),false,{label:t("Teilen"),fn:function(){teile().catch(function(){});}});return;}
      throw e;
    }
  }catch(e){toast(t("Teilen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* ================= Notfallmappe (1.37.0) =================
   Alles, was Angehörige brauchen, falls jemand anderes übernehmen muss: laufende Verträge mit Nummern, auf Wunsch
   Ausweise, Ärzte und Notizen, am Ende Zeilen zum Ausfüllen von Hand. Entsteht im Gerät und wird nirgends abgelegt. */
var MAPPE={ausweise:true,notizen:true,aerzte:false};
function mappeAerzte(){
  var schon={},aus=[];
  DOCS.forEach(function(d){
    var n=String(d.arzt||"").trim(),k=n.toLowerCase();if(!istMed(d)||!n||schon[k])return;
    schon[k]=1;aus.push([d.fachrichtung?fachInfo(d.fachrichtung).label:t("Arzt"),n]);
  });
  return aus.sort(function(a,b){return a[0].localeCompare(b[0],locale())||a[1].localeCompare(b[1],locale());});
}
function mappeBlatt(){
  function opt(k,label){var an=!!MAPPE[k];return '<button class="abz'+(an?" an":"")+'" type="button" data-a="mappe-opt" data-k="'+k+'" role="checkbox" aria-checked="'+an+'">'+
    '<span class="wbox">'+(an?ic("check",16):"")+'</span><span class="abt"><span class="abw"><b>'+esc(label)+'</b></span></span></button>';}
  openModal('<h2 class="mhead">'+t("Notfallmappe")+'</h2>'+
    '<div class="auflbl">'+t("Zusätzlich zu den Verträgen")+'</div>'+
    '<div class="abgl">'+opt("ausweise",t("Ausweise"))+opt("notizen",t("Notizen"))+(mappeAerzte().length?opt("aerzte",t("Ärzte")):"")+'</div>'+
    '<div class="factions" style="margin-top:16px;flex-direction:column">'+
      '<button class="btn full" type="button" data-a="mappe-pdf">'+ic("download")+' '+t("PDF erstellen")+'</button>'+
      (dateiTeilenMoeglich()?'<button class="btn line full" type="button" data-a="mappe-teilen">'+ic("share")+' '+t("Teilen")+'</button>':"")+
      '<button class="btn ghost full" type="button" data-a="modal-close">'+t("Schließen")+'</button></div>');
}
function mappeWahl(b){
  var k=b.dataset.k,an=!MAPPE[k];MAPPE[k]=an;
  b.classList.toggle("an",an);b.setAttribute("aria-checked",String(an));b.querySelector(".wbox").innerHTML=an?ic("check",16):"";
}
/* Inhalt ohne Gestaltung: [{titel, eintraege:[{name, zeilen:[[Bezeichnung, Wert]]}]}] */
function mappeDaten(opt){
  opt=opt||{};
  function eintrag(name,zeilen){return {name:name,zeilen:zeilen.filter(function(z){return z&&z[1]!=null&&String(z[1]).trim()!=="";})};}
  function betrag(k,iv){return betragJe(numOrNull(k),iv||"monatlich");}
  function ausVertrag(c,a){
    var d=c.details||{},pr=artProfil(a.key),f=hatFristen(a.key)&&c.status==="aktiv"?fristInfo(c):null,td=terminDatum(c,a);
    var mensch=c.person_id?personName(c.person_id):null,kopf=[a.label,c.anbieter||(mensch&&a.kein_anbieter?mensch:"")].filter(Boolean).join(" · ");
    return eintrag(kopf,[
      [t("Person"),mensch&&kopf.indexOf(mensch)<0&&mensch!==d.inhaber?mensch:null],
      [t("Status"),vertragPhase(c)==="gekuendigt"?(c.gekuendigt_zum?tf("gekündigt zum {0}",fmtDate(c.gekuendigt_zum)):t("gekündigt")):(vertragPhase(c)==="kommend"?tf("beginnt am {0}",fmtDate(c.vertragsstart)):null)],
      [t("Tarif / Produkt"),c.produkt],
      [t("Kundennummer"),c.kundennummer],
      [t(pr.vn),c.vertragsnummer],
      [t(pr.kl).replace(/\s*\(€\)$/,""),c.kosten!=null?betrag(c.kosten,c.kosten_intervall):null],
      [t("Vertragsbeginn"),c.vertragsstart?fmtDate(c.vertragsstart):null],
      [t("Kündigung"),f&&f.kind!=="unbekannt"?(f.kind==="fest"?tf("zum {0}, spätestens am {1} kündigen",fmtDate(f.end),fmtDate(f.lastDay)):f.label+(f.sub?" – "+f.sub.split(" · ")[0]:"")):null]
    ].concat(artFelder(a.key).map(function(x){return a.termin&&x.k===a.termin.k?null:[x.l,feldText(x,d[x.k])];}))
     .concat([[a.termin?terminWas(c,a):"",td?fmtDate(td):null],[t("Notizen"),opt.notizen?c.notizen:null]]));
  }
  var teile=[];
  GRUPPEN.forEach(function(g){
    var liste=[];
    artenDerGruppe(g.k).concat(g.k==="pflicht"?["sonstiges"]:[]).forEach(function(k){
      if(AUSWEIS_ARTEN[k]&&!opt.ausweise)return;
      var a=artInfo(k),sp=spiegelArt(k);
      if(sp){   /* Strom, Gas, Wasser stehen in AllTrack */
        var e=energieInfo(sp),l=atLaufzeit(sp);
        if(e)liste.push(eintrag([a.label,e.anbieter].filter(Boolean).join(" · "),[[t("Kundennummer"),e.kundennummer],
          [t("Abschlag"),e.abschlag!=null?betrag(e.abschlag,"monatlich"):null],[t("Letzter Kündigungstag"),l&&l.frist>=todayISO()?fmtDate(l.frist)+atAngenommen(l):null]]));
        return;
      }
      CONTRACTS.filter(function(c){var ck=c.art||"sonstiges";return (ck===k||(k==="sonstiges"&&!ARTEN[ck]))&&!imArchiv(c);})
        .forEach(function(c){liste.push(ausVertrag(c,a));});
    });
    if(liste.length)teile.push({titel:t(g.label),eintraege:liste});
  });
  if(opt.aerzte){var ae=mappeAerzte();if(ae.length)teile.push({titel:t("Ärzte"),eintraege:[{name:"",zeilen:ae}]});}
  teile.push({titel:t("Von Hand ergänzen"),leer:[t("Vertrauensperson, Telefon"),t("Hausarzt"),t("Testament und Vollmachten liegen"),t("Ersatzschlüssel"),t("Zugang zu Passwörtern")]});
  return {titel:t("Notfallmappe"),haus:HH?HH.name||"":"",stand:tf("Stand {0}",fmtDate(todayISO())),personen:PERSONS.map(function(p){return p.name;}).join(", "),teile:teile};
}
async function mappePdf(m){
  var lib=await ladePdfLib(),doc=await lib.PDFDocument.create();
  var N=await doc.embedFont(lib.StandardFonts.Helvetica),F=await doc.embedFont(lib.StandardFonts.HelveticaBold);
  var B=595.28,H=841.89,R=48,UNTEN=62,WERT=R+168,seite=null,y=0,bilder={};
  var DUNKEL=[0.1,0.1,0.12],GRAU=[0.4,0.4,0.44];
  function farbe(f){return lib.rgb(f[0],f[1],f[2]);}
  function sauber(x){return String(x==null?"":x).replace(/[\u00a0\u2007\u2009\u202f]/g," ").replace(/[\u200b-\u200d\ufeff\u00ad]/g,"").replace(/\t/g," ").replace(/[\u0000-\u0009\u000b-\u001f]/g,"");}
  /* Die eingebauten PDF-Schriften kennen nur westeuropäische Zeichen – alles andere (Russisch) kommt als kleines Bild */
  function kann(x){try{N.encodeText(x);return true;}catch(e){return false;}}
  var fam=getComputedStyle(document.body).fontFamily||"sans-serif",mc=document.createElement("canvas").getContext("2d");
  function breite(x,g,fett){
    if(kann(x))return (fett?F:N).widthOfTextAtSize(x,g);
    mc.font=(fett?"700 ":"400 ")+(g*4)+"px "+fam;return mc.measureText(x).width/4;
  }
  async function bild(x,g,fett,f){
    var k=[x,g,fett,f].join("|");if(bilder[k])return bilder[k];
    var c=document.createElement("canvas"),b=breite(x,g,fett)+2,h=g*1.5;
    c.width=Math.ceil(b*4);c.height=Math.ceil(h*4);
    var z=c.getContext("2d");z.font=(fett?"700 ":"400 ")+(g*4)+"px "+fam;z.textBaseline="alphabetic";
    z.fillStyle="rgb("+f.map(function(v){return Math.round(v*255);}).join(",")+")";z.fillText(x,0,g*1.1*4);
    var blob=await new Promise(function(ok){c.toBlob(ok,"image/png");});
    return (bilder[k]={i:await doc.embedPng(new Uint8Array(await blob.arrayBuffer())),b:c.width/4,h:c.height/4,u:c.height/4-g*1.1});
  }
  async function schreib(x,px,py,g,fett,f){
    if(!x)return;
    if(kann(x)){seite.drawText(x,{x:px,y:py,size:g,font:fett?F:N,color:farbe(f)});return;}
    var b=await bild(x,g,fett,f);seite.drawImage(b.i,{x:px,y:py-b.u,width:b.b,height:b.h});
  }
  function umbruch(x,g,fett,max){
    var aus=[];
    sauber(x).split("\n").forEach(function(absatz){
      var zeile="";
      absatz.split(/ +/).forEach(function(w){
        while(breite(w,g,fett)>max){   /* ein Wort breiter als die Spalte: hart trennen */
          var i=w.length;while(i>1&&breite(w.slice(0,i),g,fett)>max)i--;
          if(zeile){aus.push(zeile);zeile="";}
          aus.push(w.slice(0,i));w=w.slice(i);
        }
        var neu=zeile?zeile+" "+w:w;
        if(zeile&&breite(neu,g,fett)>max){aus.push(zeile);zeile=w;}else zeile=neu;
      });
      aus.push(zeile);
    });
    while(aus.length>1&&!aus[aus.length-1])aus.pop();
    return aus;
  }
  function neueSeite(){seite=doc.addPage([B,H]);y=H-R;}
  function platz(h){if(y-h<UNTEN)neueSeite();}
  function strich(py,f){seite.drawLine({start:{x:R,y:py},end:{x:B-R,y:py},thickness:0.6,color:farbe(f)});}
  neueSeite();
  y-=20;await schreib(sauber(m.titel),R,y,22,true,DUNKEL);
  y-=20;await schreib(sauber([m.haus,m.stand].filter(Boolean).join(" · ")),R,y,10.5,false,GRAU);
  if(m.personen){var pz=umbruch(m.personen,10.5,false,B-2*R);for(var q=0;q<pz.length;q++){y-=15;await schreib(pz[q],R,y,10.5,false,GRAU);}}
  for(var i=0;i<m.teile.length;i++){
    var teil=m.teile[i];
    platz(teil.leer?60+teil.leer.length*30:96);   /* Überschrift nie allein am Seitenende; „von Hand“ bleibt zusammen */
    y-=32;await schreib(sauber(teil.titel),R,y,14,true,DUNKEL);y-=8;strich(y,DUNKEL);y-=4;
    if(teil.leer){
      for(var l=0;l<teil.leer.length;l++){y-=30;await schreib(sauber(teil.leer[l]),R,y,10,false,GRAU);
        seite.drawLine({start:{x:WERT+20,y:y-2},end:{x:B-R,y:y-2},thickness:0.6,color:farbe(GRAU)});}
      continue;
    }
    for(var e=0;e<teil.eintraege.length;e++){
      var ein=teil.eintraege[e],zz=ein.zeilen.map(function(z){return [umbruch(z[0],9.5,false,WERT-R-10),umbruch(z[1],9.5,false,B-R-WERT)];});
      var hoehe=22+zz.reduce(function(s,z){return s+Math.max(z[0].length,z[1].length)*13+2;},0);
      platz(Math.min(hoehe,220));   /* kurze Einträge nicht trennen */
      if(ein.name){var nz=umbruch(ein.name,11,true,B-2*R);y-=4;for(var nn=0;nn<nz.length;nn++){y-=15;await schreib(nz[nn],R,y,11,true,DUNKEL);}}
      for(var k=0;k<zz.length;k++){
        var n=Math.max(zz[k][0].length,zz[k][1].length);
        for(var r=0;r<n;r++){platz(14);y-=13;await schreib(zz[k][0][r],R,y,9.5,false,GRAU);await schreib(zz[k][1][r],WERT,y,9.5,false,DUNKEL);}
        y-=2;
      }
      y-=6;
    }
  }
  var alle=doc.getPages();
  for(var s=0;s<alle.length;s++){
    seite=alle[s];
    await schreib(sauber(t("Vertraulich")+(m.haus?" · "+m.haus:"")),R,34,8.5,false,GRAU);
    var sz=tf("Seite {0} von {1}",s+1,alle.length);await schreib(sz,B-R-breite(sz,8.5,false),34,8.5,false,GRAU);
  }
  doc.setTitle(m.titel+(m.haus?" – "+m.haus:""));doc.setLanguage(curLang);doc.setCreator("All-Home");doc.setProducer("All-Home");
  return new Blob([await doc.save()],{type:"application/pdf"});
}
async function mappeErstellen(teilen){
  /* lieber keine Mappe als eine, in der still etwas fehlt */
  if(teileFehlen().length){toast(t("Nicht alles geladen – bitte neu laden und noch einmal versuchen."),true);return;}
  try{
    var m=mappeDaten(MAPPE),blob=await mappePdf(m);
    var name=(m.titel+(m.haus?" "+m.haus:"")+" "+todayISO()).replace(/[\\/:*?"<>|\u0000-\u001f]+/g,"_")+".pdf";
    if(teilen){await dateiTeilen({blob:blob,name:name,mime:"application/pdf"},m.titel);return;}
    lade(blob,name);if(!istApp())toastOk(t("PDF erstellt"));
  }catch(e){toast(t("PDF ließ sich nicht erstellen")+": "+errMsg(e),true);}
}
/* Bildseiten in Ablagereihenfolge zu einem PDF; A4 und Ausweisformat behalten ihr Maß,
   alles andere wird auf höchstens A4-Höhe verkleinert */
async function seitenAlsPdf(pfade){
  var lib=await ladePdfLib(),doc=await lib.PDFDocument.create();
  for(var i=0;i<pfade.length;i++){
    var dl=await sb.storage.from(BUCKET).download(pfade[i]);
    if(dl.error||!dl.data)throw new Error(tf("Seite {0} konnte nicht geladen werden.",i+1));
    var bytes=new Uint8Array(await dl.data.arrayBuffer()),bild;
    try{
      if(bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4E)bild=await doc.embedPng(bytes);
      else if(bytes[0]===0xFF&&bytes[1]===0xD8)bild=await doc.embedJpg(bytes);
      else bild=await doc.embedJpg(await alsJpegBytes(dl.data));
    }catch(e){throw new Error(tf("Seite {0} lässt sich nicht umwandeln.",i+1));}
    var m=sbSeitenMass(bild.width,bild.height),g=Math.max(m[0],m[1]);
    if(g>841.89)m=[m[0]*841.89/g,m[1]*841.89/g];
    doc.addPage(m).drawImage(bild,{x:0,y:0,width:m[0],height:m[1]});
  }
  return new Blob([await doc.save()],{type:"application/pdf"});
}
async function alsJpegBytes(blob){
  var bmp=await createImageBitmap(blob),c=document.createElement("canvas");
  c.width=bmp.width;c.height=bmp.height;
  var g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(bmp,0,0);
  if(bmp.close)bmp.close();
  var j=await new Promise(function(ok){c.toBlob(ok,"image/jpeg",0.92);});
  if(!j)throw new Error("jpeg");
  return new Uint8Array(await j.arrayBuffer());
}
/* Betrachter für Dokumente aus mehreren Bildern – blättern, einzeln im Tab öffnen */
var BB=null;
async function bildBetrachter(d,pfade){
  try{
    var r=await sb.storage.from(BUCKET).createSignedUrls(pfade,300);
    if(r.error)throw r.error;
    BB={urls:(r.data||[]).map(function(x){return x.signedUrl;}),i:0};
    if(!BB.urls.length||BB.urls.some(function(u){return !u;}))throw new Error(t("Nicht alle Seiten sind erreichbar."));
    openModal('<h2 class="mhead">'+esc(docTitel(d))+'</h2>'+
      '<div class="bb"><img id="bbBild" src="'+esc(BB.urls[0])+'" alt="'+esc(tf("Seite {0}",1))+'"></div>'+
      '<div class="bbnav"><button class="ibtn" data-a="bb" data-r="-1" id="bbZ" disabled aria-label="'+esc(t("Vorherige Seite"))+'">'+ic("left")+'</button>'+
        '<span id="bbN">'+tf("Seite {0} von {1}",1,BB.urls.length)+'</span>'+
        '<button class="ibtn" data-a="bb" data-r="1" id="bbV" aria-label="'+esc(t("Nächste Seite"))+'">'+ic("right")+'</button></div>'+
      '<div class="factions"><button class="btn" data-a="d-laden" data-id="'+d.id+'">'+ic("download")+' '+t("Als PDF herunterladen")+'</button>'+
      '<button class="btn ghost" data-a="bb-tab">'+ic(istApp()?"extern":"share")+' '+(istApp()?t("Seite öffnen mit …"):t("Seite in neuem Tab öffnen"))+'</button>'+
      '<button class="btn ghost" data-a="modal-close">'+t("Schließen")+'</button></div>');
  }catch(e){toast(t("Konnte Dokument nicht öffnen")+": "+errMsg(e),true);}
}
function bbBlaettern(r){
  if(!BB)return;var n=BB.urls.length,i=Math.max(0,Math.min(n-1,BB.i+r));if(i===BB.i)return;BB.i=i;
  var b=$("#bbBild");if(b){b.src=BB.urls[i];b.alt=tf("Seite {0}",i+1);}
  var nn=$("#bbN");if(nn)nn.textContent=tf("Seite {0} von {1}",i+1,n);
  var z=$("#bbZ"),v=$("#bbV");if(z)z.disabled=!i;if(v)v.disabled=i>=n-1;
}
function dokPfade(d){return [d.storage_path].concat(d.weitere_seiten||[]).filter(Boolean);}
/* Dateien, auf die noch ein anderer Eintrag zeigt (z. B. ein doppelter Eintrag nach dem Zusammenführen von Seiten,
   dessen Löschen scheiterte), bleiben liegen – sonst fehlte dem anderen Dokument eine Seite */
function pfadeNurHier(pfade,ids,weitere){
  var genutzt={};
  DOCS.concat(weitere||[]).forEach(function(x){if(ids.indexOf(x.id)<0)dokPfade(x).forEach(function(p){genutzt[p]=1;});});
  return pfade.filter(function(p,i){return p&&!genutzt[p]&&pfade.indexOf(p)===i;});
}
async function dokumentLoeschen(id){
  var d=dokById(id);if(!d)return;
  if(!await rueckfrage({titel:tf("„{0}“ löschen?",docTitel(d)),text:t("Liegt noch 30 Tage im Papierkorb."),ja:t("Dokument löschen"),gefahr:true}))return;
  try{
    await papierkorbSetzen("documents",[id],true,t("Es wurde nichts gelöscht – fehlende Berechtigung oder das Dokument ist schon weg."));
    closeModal(true);await ladeDaten();render();
    toastRueck(t("Dokument gelöscht"),function(){return papierkorbZurueck("documents",[id]);},true);
  }catch(e){toast(t("Löschen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* ---- Dokumente: alle an einem Ort, eigener Platz in der Leiste (1.28.0) ----
   „Alle“ zeigt auch Arztdokumente, „Verträge“ nur zugeordnete (ohne Nebenkosten), „Ohne Vertrag“ lässt
   Arztdokumente aus. Filter, Auswahl-Modus und Herkunft stehen in der Adresse (#/dokumente?f=ohne&wahl=1&von=start). */
/* Zugeordnet ist nur, was an einem Vertrag DIESES Hauses hängt – ein Verweis auf
   einen Vertrag, den es hier nicht gibt, ließe das Dokument sonst nirgends erscheinen. */
function hatVertrag(d){return !!(d.contract_id&&vertragById(d.contract_id));}
/* Noch nicht ausgelesen: ausdrücklich markiert oder die KI lief nie durch (z. B. Tagesbudget aufgebraucht, Netzfehler) */
function kiFehlt(d){return !!d&&(!!d.ki_pending||(!d.extracted&&!d.ohne_ki&&!d.nk_id&&d.bereich!=="medizin"));}
/* Nebenkostenabrechnungen gehören zu ihrem Jahr, nicht in einen Vertrag (1.41.1): Sie stehen unter „Nebenkosten“ – dort auch,
   solange sie noch nicht erfasst sind – und werden dort ausgelesen. */
function istNkDok(d){return !!d&&(!!d.nk_id||nkSicher(d));}
function nkDokZeit(d){var n=d&&d.nk_id?nkById(d.nk_id):null;return n?nkLabel(n):"";}
function dokumenteOhneVertrag(){return DOCS.filter(function(d){return !istMed(d)&&!hatVertrag(d)&&!istNkDok(d);});}
function dokumenteOhneKi(){return DOCS.filter(function(d){return !istMed(d)&&kiFehlt(d)&&!istNkDok(d);});}
/* „Alle“ heißt alle – auch Arztdokumente (1.24.0), jedes nach seinem eigenen Datum */
function dokSortDatum(d){return String((istMed(d)?medDatum(d):docDatum(d))||"");}
function alleDokumente(){
  return DOCS.slice().sort(function(x,y){return dokSortDatum(y).localeCompare(dokSortDatum(x));});
}
/* Gezielte Auswahl – nie „alle“ auf einen Schlag: In der Ablage liegen oft
   auch Dokumente, die bleiben sollen (Bescheide, Mitteilungen). */
var ABLAGE_WAHL={},DOK_Q="";
function dokAdresse(p,neu){
  var q=Object.assign({f:p.f,wahl:p.wahl,von:p.von},neu||{});
  var teile=Object.keys(q).filter(function(k){return q[k];}).map(function(k){return k+"="+encodeURIComponent(q[k]);});
  return "#/dokumente"+(teile.length?"?"+teile.join("&"):"");
}
/* Karte über der Liste: noch nicht ausgelesene Dokumente auf einmal lesen */
function nachholKarte(){
  var n=dokumenteOhneKi().length;if(!n)return "";
  return '<div class="sug warn" style="margin-bottom:12px"><span class="si">'+ic("refresh")+'</span><div class="sb2">'+
    '<div class="st">'+tn(n,"{0} Dokument noch nicht ausgelesen","{0} Dokumente noch nicht ausgelesen")+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="d-alle-nachholen">'+ic("sparkles")+' '+t("Jetzt lesen")+'</button></div></div></div>';
}
function dokFilterAktiv(){var rt=route();if(rt.name==="ablage"||rt.params.f==="ohne")return "ohne";return rt.params.f==="vertraege"?"vertraege":"alle";}
function dokListeAktuell(){var f=dokFilterAktiv();return f==="ohne"?dokumenteOhneVertrag():(f==="vertraege"?dokumenteMitVertrag():alleDokumente());}
/* Reiter „Verträge“: an einem Vertrag dieses Hauses, ohne Arzt- und Nebenkosten-Dokumente (die haben eigene Reiter) */
function dokumenteMitVertrag(){return alleDokumente().filter(function(d){return !istMed(d)&&!d.nk_id&&hatVertrag(d);});}
/* ---- Suchen (1.38.0) ----
   Jedes Wort muss vorkommen, die Reihenfolge ist egal. Umlaute, Satzzeichen und Groß/klein zählen nicht, andere Schriften
   (Russisch) bleiben erhalten. Wörter mit Ziffern (Kennzeichen, Nummern) treffen auch mit anderen Leerzeichen: FBSK1990 = FB SK 1990. */
function suchNorm(s){
  s=String(s||"").normalize("NFC").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").replace(/ё/g,"е");
  return " "+s.replace(/[^\p{L}\p{N}]+/gu," ").trim()+" ";
}
function suchWoerter(q){
  var aus=[];
  String(q||"").split(/\s+/).forEach(function(w){
    var n=suchNorm(w).trim();if(!n)return;
    if(/\d/.test(n)){var eng=n.replace(/ /g,"");aus.push({w:n,eng:eng.length>=4?eng:""});}
    else n.split(" ").forEach(function(x){aus.push({w:x,eng:""});});
  });
  return aus;
}
function suchTrifft(norm,woerter){
  return woerter.every(function(x){return norm.indexOf(x.w)>=0||(!!x.eng&&norm.replace(/ /g,"").indexOf(x.eng)>=0);});
}
function dokSuchtext(d){
  if(istMed(d))return suchNorm([docTitel(d),d.filename,d.arzt,medTypInfo(d.med_typ).label,t("Gesundheit"),personName(d.person_id),fmtDate(medDatum(d))].filter(Boolean).join(" "));
  var c=hatVertrag(d)?vertragById(d.contract_id):null,ext=d.extracted||{};
  return suchNorm([docTitel(d),d.filename,dtInfo(d.doc_type).label,fmtDate(docDatum(d)),
    c?c.anbieter:"",c?artInfo(c.art||"sonstiges").label:"",ext.anbieter,nkDokZeit(d)].filter(Boolean).join(" "));
}
function dokPasst(d){var q=DOK_Q.trim().toLowerCase();return !q||suchTrifft(dokSuchtext(d),suchWoerter(q))||(VT_CACHE.q===q&&!!VT_CACHE.ids[d.id]);}
/* Suche im Text gescannter Dokumente – in der Datenbank, der Text wird nicht mitgeladen */
var VT_CACHE={q:"",ids:{}},VT_UHR=null;
/* Schreibweisen eines Suchworts: Umlaute und ß auch umschrieben (Straße ↔ Strasse, Kündigung ↔ Kuendigung) */
function suchVarianten(w){
  var v=[w];
  [w.replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss"),
   w.replace(/ae/g,"ä").replace(/oe/g,"ö").replace(/ue/g,"ü"),
   w.replace(/ss/g,"ß")].forEach(function(x){if(v.indexOf(x)<0)v.push(x);});
  return v;
}
/* Volltext in der Datenbank: jedes Wort muss vorkommen, die Reihenfolge ist egal
   („Telekom Rechnung“ findet auch „Rechnung … Telekom“). Zeichen, die die Filtersprache
   von PostgREST stören, fallen weg. */
async function volltextSuche(q){
  if(!HH||String(q).trim().length<3)return [];
  var woerter=String(q).toLowerCase().replace(/[,()"*%_\\:]/g," ").split(/\s+/).filter(function(w){return w.length>=2;}).slice(0,6);
  if(!woerter.length)return [];
  try{
    var abfrage=ohnePapierkorb(sb.from("documents").select("id").eq("household_id",HH.id));
    woerter.forEach(function(w){abfrage=abfrage.or(suchVarianten(w).map(function(x){return "volltext.ilike.*"+x+"*";}).join(","));});
    var r=await abfrage.limit(50);
    return r&&!r.error?(r.data||[]).map(function(x){return x.id;}):[];
  }catch(e){return [];}
}
function ablageAuswahl(){return dokListeAktuell().filter(function(d){return ABLAGE_WAHL[d.id];});}
function dokZeile(d,wahl,mitVertrag){
  var med=istMed(d),ty=med?medTypInfo(d.med_typ):dtInfo(d.doc_type),c=hatVertrag(d)?vertragById(d.contract_id):null,an=!!ABLAGE_WAHL[d.id],nkZ=nkDokZeit(d);
  var such=' data-such="'+esc(dokSuchtext(d))+'"'+(dokPasst(d)?"":" hidden");
  var meta=med?'<span class="dm"><span>'+esc(ty.label)+'</span><span>'+fmtDate(medDatum(d))+'</span><span>'+esc(personName(d.person_id)||t("Gesundheit"))+'</span></span>'
    :'<span class="dm"><span>'+ty.label+'</span><span>'+fmtDate(docDatum(d))+'</span>'+
    (!mitVertrag?(kiFehlt(d)?'<span class="pill warnp">'+t("Noch nicht ausgelesen")+'</span>':""):c?'<span>'+esc(c.anbieter||artInfo(c.art||"sonstiges").label)+'</span>'
      :istNkDok(d)?(!d.nk_id?'<span class="pill">'+t("noch nicht erfasst")+'</span>':nkZ&&docTitel(d).indexOf(nkZ)<0?'<span>'+esc(tf("Abrechnung {0}",nkZ))+'</span>':"")
      :'<span class="pill'+(kiFehlt(d)?" warnp":"")+'">'+(kiFehlt(d)?t("Noch nicht ausgelesen"):t("nicht zugeordnet"))+'</span>')+'</span>';
  such+=' data-dok="'+d.id+'"';
  if(wahl)return '<div class="drow3 wahl'+(an?" an":"")+'"'+such+'>'+
    '<button class="wbox" data-a="ab-wahl" data-id="'+d.id+'" role="checkbox" aria-checked="'+an+'" aria-label="'+esc(t("Auswählen"))+'">'+(an?ic("check",16):"")+'</button>'+
    '<button class="wtxt" data-a="ab-wahl" data-id="'+d.id+'"><span class="dn">'+esc(docTitel(d))+'</span>'+meta+'</button>'+
    '<button class="ibtn" data-a="d-open" data-id="'+d.id+'" aria-label="'+esc(t("Öffnen"))+'">'+ic("doc",18)+'</button></div>';
  return blickZeile(d,"d-open",
    '<span class="di">'+sym(ty.icon)+'</span>'+
    '<span class="db"><span class="dn">'+esc(docTitel(d))+'</span>'+meta+'</span>',such);
}
function viewDokumente(){
  var rt=route(),p=rt.params;
  if(rt.name==="ablage")p.f="ohne";
  var f=dokFilterAktiv(),wahl=p.wahl==="1";
  var liste=dokListeAktuell(),nAlle=alleDokumente().length;
  if(!wahl)ABLAGE_WAHL={};
  Object.keys(ABLAGE_WAHL).forEach(function(id){if(!liste.some(function(d){return d.id===id;}))delete ABLAGE_WAHL[id];});
  var n=ablageAuswahl().length,sicht=liste.filter(dokPasst);
  var alle=sicht.length&&sicht.every(function(d){return ABLAGE_WAHL[d.id];});
  /* eigener Platz in der Leiste: Kopfzeile wie Start; aus „Zu erledigen“ kommend zurück zum Start */
  var kopf=(p.von==="start"?zurueck("#/start",t("Start")):topBar())+seitenTitel(t("Dokumente"))+dokReiter(p,f);
  if(nAlle)medVolltextLaden();
  if(!nAlle)return kopf+'<section class="card"><div class="empty"><div class="ei">'+ic("folder",28)+'</div>'+
    '<h2>'+t("Noch keine Dokumente")+'</h2></div>'+
    '<div class="factions"><a class="btn" href="#/neu">'+ic("plus")+' '+t("Hinzufügen")+'</a></div></section>';
  return kopf+
    (f==="ohne"&&!wahl?nachholKarte()+vorschlagListe(liste):"")+
    (f==="alle"&&!wahl?'<div id="vtPlatz">'+suchtextKarte()+'</div>':"")+
    (liste.length
      ?'<div class="filt dsrow"><input class="inp" id="dsuche" type="search" value="'+esc(DOK_Q)+'" placeholder="'+esc(t("Dokument suchen"))+'" aria-label="'+esc(t("Dokument suchen"))+'" autocomplete="off">'+
          '<a class="btn ghost sm" href="'+dokAdresse(p,{wahl:wahl?"":"1"})+'">'+(wahl?t("Fertig"):t("Auswählen"))+'</a></div>'+
        '<section class="card"><div class="dlist" id="dliste">'+liste.map(function(d){return dokZeile(d,wahl,f!=="ohne");}).join("")+'</div>'+
          '<p class="hint" id="dleer"'+(sicht.length?" hidden":"")+'>'+t("Nichts gefunden.")+'</p></section>'+
        (wahl?'<div class="factions">'+
          '<button class="btn danger" data-a="d-del-wahl"'+(n?"":" disabled")+'>'+ic("trash")+' '+
            (n?tn(n,"{0} Dokument löschen","{0} Dokumente löschen"):t("Dokumente zum Löschen antippen"))+'</button>'+
          (n&&HOUSEHOLDS.length>1&&HH&&ichAdmin(HH.id)?'<button class="btn ghost" data-a="uz-doks">'+ic("house")+' '+t("In anderen Haushalt")+'</button>':"")+
          '<button class="btn ghost" data-a="ab-alle">'+(alle?t("Auswahl aufheben"):t("Alle auswählen"))+'</button>'+
        '</div>':"")
      :'<section class="card"><div class="empty"><div class="ei">'+ic(f==="ohne"?"check":"folder",28)+'</div><h2>'+(f==="ohne"?t("Alles zugeordnet"):t("Noch keine Dokumente"))+'</h2></div></section>');
}
/* Reiter (1.28.0): Alle · Verträge · Gesundheit · Nebenkosten · Ohne Vertrag – immer sichtbar, auch ohne Dokumente,
   denn Gesundheit und Nebenkosten sind nur hier erreichbar. Diese beiden öffnen ihren ganzen Bereich.
   Die Zahl zählt, was man dahinter sieht: Dokumente, bei Nebenkosten die Abrechnungen. */
function dokReiter(p,f){
  var nG=DOCS.filter(istMed).length;
  function reiter(href,label,n,an){
    return '<a class="lb'+(an?" on":"")+'" href="'+href+'"'+(an?' aria-current="page"':"")+'>'+esc(label)+(n?' <span class="pill">'+n+'</span>':"")+'</a>';
  }
  return '<nav class="langrow dokf doktabs" aria-label="'+esc(t("Dokumente"))+'">'+
    reiter(dokAdresse(p,{f:"",wahl:""}),t("Alle"),alleDokumente().length,f==="alle")+
    reiter(dokAdresse(p,{f:"vertraege",wahl:""}),t("Verträge"),dokumenteMitVertrag().length,f==="vertraege")+
    reiter("#/gesundheit",t("Gesundheit"),nG,false)+
    reiter("#/nebenkosten",t("Nebenkosten"),NK.length,false)+
    reiter(dokAdresse(p,{f:"ohne",wahl:""}),t("Ohne Vertrag"),dokumenteOhneVertrag().length,f==="ohne")+
  '</nav>';
}
/* Live-Suche ohne neu zu zeichnen – der Begriff bleibt für die nächste Zeichnung stehen */
function dokFilter(q){
  DOK_Q=String(q||"");var nq=DOK_Q.trim().toLowerCase(),w=suchWoerter(nq),treffer=0;
  document.querySelectorAll("#dliste>[data-such]").forEach(function(z){
    var ja=suchTrifft(String(z.getAttribute("data-such")),w);z.hidden=!ja;if(ja)treffer++;
  });
  var leer=$("#dleer");if(leer)leer.hidden=!!treffer;
  clearTimeout(VT_UHR);
  if(nq.length<3)return;
  VT_UHR=setTimeout(function(){
    volltextSuche(nq).then(function(ids){
      if(DOK_Q.trim().toLowerCase()!==nq)return;
      VT_CACHE={q:nq,ids:{}};ids.forEach(function(id){VT_CACHE.ids[id]=1;});
      var mehr=0;
      document.querySelectorAll("#dliste>[data-dok]").forEach(function(z){if(z.hidden&&VT_CACHE.ids[z.getAttribute("data-dok")]){z.hidden=false;mehr++;}});
      if(mehr){var l=$("#dleer");if(l)l.hidden=true;}
    });
  },300);
}
function ablageWahl(id){if(ABLAGE_WAHL[id])delete ABLAGE_WAHL[id];else ABLAGE_WAHL[id]=1;render();}
/* „Alle auswählen“ meint alle, die gerade zu sehen sind (Filter + Suche) */
function ablageAlle(){
  var sicht=dokListeAktuell().filter(dokPasst),alle=sicht.length&&sicht.every(function(d){return ABLAGE_WAHL[d.id];});
  sicht.forEach(function(d){if(alle)delete ABLAGE_WAHL[d.id];else ABLAGE_WAHL[d.id]=1;});
  render();
}
async function dokumenteAuswahlLoeschen(){
  var liste=ablageAuswahl();if(!liste.length)return;
  var namen=liste.slice(0,6).map(function(d){return docTitel(d);});if(liste.length>6)namen.push("…");
  if(!await rueckfrage({titel:tn(liste.length,"{0} Dokument löschen?","{0} Dokumente löschen?"),text:tn(liste.length,"Liegt noch 30 Tage im Papierkorb.","Liegen noch 30 Tage im Papierkorb."),liste:namen,ja:tn(liste.length,"{0} Dokument löschen","{0} Dokumente löschen"),gefahr:true}))return;
  var knopf=document.querySelector('[data-a="d-del-wahl"]');if(knopf){knopf.disabled=true;knopf.textContent=t("Wird gelöscht …");}
  try{
    var ids=liste.map(function(d){return d.id;}),weg=await papierkorbSetzen("documents",ids,true,t("Es wurde nichts gelöscht – fehlende Berechtigung oder das Dokument ist schon weg."));
    if(weg<liste.length)throw new Error(tf("Nur {0} von {1} Dokumenten wurden gelöscht – fehlende Berechtigung?",weg,liste.length));
    ABLAGE_WAHL={};
    await ladeDaten();render();
    toastRueck(tn(liste.length,"{0} Dokument gelöscht","{0} Dokumente gelöscht"),function(){return papierkorbZurueck("documents",ids);},true);
  }catch(x){
    toast(t("Löschen fehlgeschlagen")+": "+errMsg(x),true);
    await ladeDaten();render();
  }
}
function dokumentZuordnen(id){
  var g=dokGruppe(id);if(!g)return;
  var vorschlag=artFuerDok(g.docs[0]),va=artInfo(vorschlag),mehr=g.docs.length>1;
  var fund=null;g.docs.some(function(x){fund=findeVertragMitGrund(x.extracted);return !!fund;});
  var passt=fund?fund.c.id:null;
  function rang(c){return c.id===passt?0:(c.art===vorschlag?1:2);}
  var liste=CONTRACTS.slice().sort(function(a,b){return rang(a)-rang(b);});
  openModal('<h2 class="mhead">'+(mehr?tf("{0} Dokumente zuordnen",g.docs.length):t("Dokument zuordnen"))+'</h2><div class="mlist">'+
    '<button class="setupcat" data-a="d-link-neu" data-id="'+esc(id)+'" data-k="'+esc(vorschlag)+'"><span>'+ic("plus")+'</span>'+
      '<span><b>'+tf(va.kein_anbieter?"Neuer Eintrag: {0}":"Neuer Vertrag: {0}",esc(va.label))+'</b><br><span class="mut" style="font-size:var(--fs2)">'+(mehr?t("aus diesen Dokumenten"):t("aus diesem Dokument"))+'</span></span></button>'+
    (liste.length?'</div><div class="mgrp">'+t("Vorhandene Einträge")+'</div><div class="mlist">':"")+
    liste.map(function(c){
      var a=artInfo(c.art||"sonstiges");
      return '<button class="setupcat" data-a="d-link-pick" data-id="'+esc(id)+'" data-cid="'+c.id+'">'+
        '<span>'+sym(a.icon)+'</span><span><b>'+esc(c.anbieter||a.label)+'</b><br><span class="mut" style="font-size:var(--fs2)">'+esc(a.label)+'</span></span>'+
        (c.id===passt?'<span class="pill">'+t("passt")+'</span>':"")+'</button>';
    }).join("")+'</div>'+
    blattZu(t("Abbrechen")));
}
/* Neuer Eintrag aus einem abgelegten Dokument: Formular mit den gelesenen Angaben, das Dokument hängt danach daran */
function dokumentNeuerEintrag(ids,art){
  var g=dokGruppe(ids);if(!g)return;
  closeModal(true);reviewNeuerVertrag(art||artFuerDok(g.docs[0]),g);
}
async function dokumentVerknuepfen(ids,cid){
  var liste=String(ids||"").split(",").filter(Boolean);
  try{
    for(var i=0;i<liste.length;i++){var r=await sb.from("documents").update({contract_id:cid||null}).eq("id",liste[i]);if(r.error)throw r.error;}
    closeModal(true);await ladeDaten();
    var ergL=cid?await vertragErgaenzen(cid,liste):[];if(ergL.length)await ladeDaten();
    if(REVIEW&&liste.indexOf(REVIEW.id)>=0){REVIEW=dokById(REVIEW.id)||REVIEW;REVIEW_WAHL=null;REVIEW_TROTZDEM=false;}
    render();
    toastOk(ergaenztText(ergL,tn(liste.length,"Dokument zugeordnet","{0} Dokumente zugeordnet")));
  }catch(e){toast(t("Zuordnen fehlgeschlagen")+": "+errMsg(e),true);await ladeDaten();render();}
}
/* Datei eines Dokuments für die KI: Scan-Seiten als Bilder, sonst das PDF */
async function dokQuelle(d){
  if((d.weitere_seiten||[]).length||/^image\//.test(d.mime_type||""))return {bilder:await bilderDesDokuments(d)};
  var dl=await sb.storage.from(BUCKET).download(d.storage_path);
  if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));
  var pdf=new Uint8Array(await dl.data.arrayBuffer());
  if(pdf.length>14*1024*1024)throw hinweisFehler(t("Datei zu groß für die Analyse (max. ca. 14 MB)."));
  return {pdf:pdf};
}
/* Alle noch nicht ausgelesenen Dokumente nacheinander lesen. Danach zeigt „Ohne Vertrag“ die Vorschläge:
   passender Vertrag → zuordnen, sonst neuer Vertrag aus dem Dokument (Dokumente hängen danach automatisch daran). */
async function analyseAlleNachholen(){
  var liste=dokumenteOhneKi();if(!liste.length||NACHHOLEN)return;
  NACHHOLEN=true;var gut=[],stopp=null,fehler=0;
  try{
    for(var i=0;i<liste.length;i++){
      nkArbeit(tf("Dokument {0} von {1} wird gelesen …",i+1,liste.length));
      var erg;
      try{erg=await kiAuslesen(liste[i],await dokQuelle(liste[i]),false,true);}catch(e){erg="fehler";}
      if(erg==="ok")gut.push(liste[i]);else if(erg==="fehler")fehler++;else{stopp=erg;break;}
    }
    closeModal(true);await ladeDaten();
    suchtextEinreihen(gut.map(function(d){return d.id;}));
    var ergN=[];
    for(var j=0;j<gut.length;j++)if(gut[j].contract_id&&vertragById(gut[j].contract_id))ergN=ergN.concat(await vertragErgaenzen(gut[j].contract_id,[gut[j].id]));
    if(ergN.length)await ladeDaten();
    go("#/dokumente?f=ohne");render();
    if(stopp)toast((gut.length?tn(gut.length,"{0} Dokument ausgelesen","{0} Dokumente ausgelesen")+" · ":"")+stopp,true);
    else toast(gut.length?ergaenztText(ergN,tn(gut.length,"{0} Dokument ausgelesen","{0} Dokumente ausgelesen"))+(fehler?" · "+tn(fehler,"{0} ging nicht","{0} gingen nicht"):""):t("Nichts ausgelesen"),!gut.length,null,!!gut.length);
  }catch(e){closeModal(true);toast(t("Nachholen fehlgeschlagen")+": "+errMsg(e),true);}
  finally{NACHHOLEN=false;}
}
/* Auslesen nachholen oder neu auslesen – danach prüfen und abgleichen */
var NACHHOLEN=false;
/* stufe: Genauigkeit für diesmal („Neu lesen“, 1.29.0) · knopfEl: der gedrückte Knopf zeigt „All-Home liest …“ */
async function analyseNachholen(id,stufe,knopfEl){
  var d=dokById(id);if(!d||NACHHOLEN)return;
  NACHHOLEN=true;
  var knopf=knopfEl||document.querySelector('[data-a="d-reanalyze"]'),knopfVorher=knopf?knopf.innerHTML:"";if(knopf){knopf.disabled=true;knopf.textContent=t("All-Home liest …");}
  try{
    var quelle=await dokQuelle(d);
    var erg=await kiAuslesen(d,quelle,istMed(d),false,stufe);
    if(erg!=="ok")return;
    closeModal(true);await ladeDaten();
    suchtextEinreihen([d.id]);
    var ergN=d.contract_id?await vertragErgaenzen(d.contract_id,[id]):[];if(ergN.length)await ladeDaten();
    REVIEW=dokById(id);REVIEW_WAHL=null;REVIEW_TROTZDEM=false;
    if(REVIEW)go("#/neu");else render();
    toastOk(ergaenztText(ergN,t("Analyse nachgeholt")));
  }catch(e){toast(t("Nachholen fehlgeschlagen")+": "+errMsg(e),true);}
  finally{NACHHOLEN=false;if(knopf&&knopf.isConnected){knopf.disabled=false;knopf.innerHTML=knopfVorher;}}
}
/* ---- Nachübersetzen beim Öffnen ---- */
var transBusy={};
async function uebersetzeDok(id){
  var d=dokById(id);
  if(!d||curLang===aiLangOf(d)||transBusy[id])return false;
  var ext=d.extracted||{},quelle={};
  if(d.titel)quelle.titel=d.titel;
  if(d.zusammenfassung)quelle.zusammenfassung=d.zusammenfassung;
  if(Array.isArray(ext.wichtig)&&ext.wichtig.length)quelle.wichtig=ext.wichtig;
  if(ext.hinweise)quelle.hinweise=ext.hinweise;
  if(ext.behandlung)quelle.behandlung=ext.behandlung;
  var keys=Object.keys(quelle);if(!keys.length)return false;
  var box=(d.i18n&&d.i18n[curLang])||{};
  var fehlt=keys.some(function(k){var v=box[k];return v==null||v===""||(Array.isArray(v)&&!v.length);});
  if(!fehlt)return false;
  transBusy[id]=true;
  try{
    var b=await edgeRuf(EDGE_TRANS,{texte:quelle,ziel:curLang,quelle:aiLangOf(d),model:"basic"});
    if(!b.uebersetzung)return false;
    var neu=Object.assign({},d.i18n||{});
    neu[curLang]=Object.assign({},neu[curLang]||{},b.uebersetzung);
    var r=await sb.from("documents").update({i18n:neu}).eq("id",id);
    if(r.error)throw r.error;
    d.i18n=neu;return true;
  }catch(e){return false;}
  finally{transBusy[id]=false;}
}

/* ================= Gesundheit =================
   Eigener Bereich: Arztdokumente, Erklärung der Abrechnungsziffern,
   Steuerübersicht. Personen gibt es NUR hier (als Patient). */
var FACH={
  hausarzt:{label:"Hausarzt",icon:"stethoskop"},zahnarzt:{label:"Zahnarzt",icon:"zahn"},
  kieferorthopaede:{label:"Kieferorthopäde",icon:"zahnspange"},augenarzt:{label:"Augenarzt",icon:"brille"},
  orthopaede:{label:"Orthopäde",icon:"knochen"},hautarzt:{label:"Hautarzt",icon:"flasche"},
  hno:{label:"HNO-Arzt",icon:"ohr"},frauenarzt:{label:"Frauenarzt",icon:"venus"},
  urologe:{label:"Urologe",icon:"niere"},neurologe:{label:"Neurologe",icon:"gehirn"},
  kardiologe:{label:"Kardiologe",icon:"herz_puls"},radiologe:{label:"Radiologe",icon:"roentgen"},
  kinderarzt:{label:"Kinderarzt",icon:"teddy"},psychotherapie:{label:"Psychotherapie",icon:"sprechblasen"},
  physiotherapie:{label:"Physiotherapie",icon:"bewegung"},apotheke:{label:"Apotheke",icon:"kapsel"},
  labor:{label:"Labor",icon:"kolben"},krankenhaus:{label:"Krankenhaus",icon:"klinik"},
  sonstiges:{label:"Sonstige",icon:"kreuz"}
};
var MEDTYP={
  rechnung:{label:"Arztrechnung",icon:"beleg"},befund:{label:"Befund",icon:"klemmbrett"},
  rezept:{label:"Rezept",icon:"kapsel"},attest:{label:"Attest / AU",icon:"attest"},
  laborwerte:{label:"Laborwerte",icon:"kolben"},ueberweisung:{label:"Überweisung",icon:"weiter"},
  impfung:{label:"Impfung",icon:"spritze"},roentgen:{label:"Röntgen / Bild",icon:"roentgen"},
  arztbrief:{label:"Arztbrief",icon:"brief"},sonstiges:{label:"Sonstiges",icon:"kreuz"}
};
function fachInfo(k){var o=FACH[k]||FACH.sonstiges;return {icon:o.icon,label:t(o.label)};}
function medTypInfo(k){var o=MEDTYP[k]||MEDTYP.sonstiges;return {icon:o.icon,label:t(o.label)};}
function personById(id){return PERSONS.find(function(p){return p.id===id;})||null;}
function personName(id){var p=personById(id);return p?p.name:null;}

var medFilter={fach:"",jahr:"",person:"",ansicht:"zeit",ereignis:"",q:"",offen:false};
/* Ereignisarten der KI (butler-extract v23: extracted.medizin.ereignisse[].art) */
var MED_EREIGNIS={
  untersuchung:{label:"Untersuchung",icon:"stethoskop"},diagnose:{label:"Diagnose",icon:"klemmbrett"},behandlung:{label:"Behandlung",icon:"pflaster"},
  eingriff:{label:"Eingriff / OP",icon:"klinik"},impfung:{label:"Impfung",icon:"spritze"},rezept:{label:"Rezept",icon:"kapsel"},
  labor:{label:"Labor",icon:"kolben"},bildgebung:{label:"Bildgebung",icon:"roentgen"},ueberweisung:{label:"Überweisung",icon:"weiter"},
  krankschreibung:{label:"Krankschreibung",icon:"attest"},termin:{label:"Termin",icon:"calendar"},sonstiges:{label:"Sonstiges",icon:"kreuz"}
};
function ereignisInfo(k){var o=MED_EREIGNIS[k]||MED_EREIGNIS.sonstiges;return {icon:o.icon,label:t(o.label)};}
/* Ohne ausgelesene Ereignisse ist das Dokument selbst das Ereignis */
var MEDTYP_EREIGNIS={rechnung:"behandlung",befund:"untersuchung",rezept:"rezept",attest:"krankschreibung",laborwerte:"labor",
  ueberweisung:"ueberweisung",impfung:"impfung",roentgen:"bildgebung",arztbrief:"untersuchung",sonstiges:"sonstiges"};
function medDatum(d){return String(d.behandlungsdatum||d.doc_date||tsTag(d.created_at)||"");}
function isoTag(v){v=String(v||"").slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(v)?v:null;}
function kurzText(v,n){return v==null?"":String(v).replace(/\s+/g," ").trim().slice(0,n||200);}
/* Strukturierte Angaben eines Arztdokuments – geprüft, damit eine kaputte KI-Antwort nichts sprengt */
function medInfo(d){
  var ext=(d&&d.extracted)||{},m=(ext.medizin&&typeof ext.medizin==="object")?ext.medizin:{};
  function liste(a){return Array.isArray(a)?a.filter(function(x){return x&&typeof x==="object";}).slice(0,80):[];}
  return {
    da:!!ext.medizin,
    diagnosen:liste(m.diagnosen).map(function(x){return {text:kurzText(x.text,200),icd:kurzText(x.icd,12)||null};}).filter(function(x){return x.text;}),
    ereignisse:liste(m.ereignisse).map(function(x){return {datum:isoTag(x.datum),art:MED_EREIGNIS[x.art]?x.art:"sonstiges",text:kurzText(x.text,160)};}).filter(function(x){return x.text;}),
    medikamente:liste(m.medikamente).map(function(x){return {name:kurzText(x.name,80),wirkstoff:kurzText(x.wirkstoff,80)||null,dosierung:kurzText(x.dosierung,80)||null};}).filter(function(x){return x.name;}),
    laborwerte:liste(m.laborwerte).map(function(x){return {name:kurzText(x.name,80),wert:kurzText(x.wert,40),einheit:kurzText(x.einheit,20)||null,referenz:kurzText(x.referenz,40)||null,auffaellig:x.auffaellig===true};}).filter(function(x){return x.name;}),
    leistungen:liste(m.leistungen).map(function(x){return {ziffer:kurzText(x.ziffer,20)||null,text:kurzText(x.text,160),betrag:numOrNull(x.betrag)};}).filter(function(x){return x.text;}),
    folgetermin:isoTag(m.folgetermin)
  };
}
/* Ereignisse eines Dokuments; ohne eigenes Datum gilt das Behandlungsdatum */
function medEreignisse(d){
  var mi=medInfo(d),dat=medDatum(d),aus=[];
  mi.ereignisse.forEach(function(e){aus.push({datum:e.datum||dat,art:e.art,text:e.text,d:d});});
  mi.diagnosen.forEach(function(x){
    var k=artText(x.text).trim();
    if(!aus.some(function(e){return e.art==="diagnose"&&artText(e.text).indexOf(k)>=0;}))aus.push({datum:dat,art:"diagnose",text:x.text+(x.icd?" ("+x.icd+")":""),d:d});
  });
  if(mi.folgetermin)aus.push({datum:mi.folgetermin,art:"termin",text:t("Folgetermin"),d:d});
  if(!aus.length)aus.push({datum:dat,art:MEDTYP_EREIGNIS[d.med_typ]||"sonstiges",text:aiExt(d,"behandlung")||aiVal(d,"titel")||medTypInfo(d.med_typ).label,d:d});
  return aus;
}
/* ---- Suche: Titel, Arzt, Fach, Art, Patient, Behandlung, Zusammenfassung, Stichpunkte, Diagnosen, Medikamente,
   Laborwerte, Leistungen – jedes Wort muss vorkommen, Umlaute egal; dazu der Volltext in der Datenbank ---- */
function medSuchtext(d){
  var mi=medInfo(d),ext=d.extracted||{};
  return suchNorm([aiVal(d,"titel"),d.titel,d.arzt,fachInfo(d.fachrichtung||"sonstiges").label,medTypInfo(d.med_typ).label,personName(d.person_id),
    aiExt(d,"behandlung"),aiVal(d,"zusammenfassung"),Array.isArray(ext.wichtig)?ext.wichtig.join(" "):"",fmtDate(medDatum(d)),
    mi.diagnosen.map(function(x){return x.text+" "+(x.icd||"");}).join(" "),mi.ereignisse.map(function(x){return x.text;}).join(" "),
    mi.medikamente.map(function(x){return [x.name,x.wirkstoff,x.dosierung].join(" ");}).join(" "),
    mi.laborwerte.map(function(x){return x.name;}).join(" "),mi.leistungen.map(function(x){return (x.ziffer||"")+" "+x.text;}).join(" ")
  ].filter(Boolean).join(" "));
}
function medTreffer(d,q){return suchTrifft(medSuchtext(d),suchWoerter(q));}
/* Wo steht der Begriff? Für die Trefferzeile */
function medFundstelle(d,q){
  var w=suchWoerter(q);if(!w.length)return "";
  var mi=medInfo(d),kand=[].concat(
    mi.diagnosen.map(function(x){return [t("Diagnose"),x.text+(x.icd?" ("+x.icd+")":"")];}),
    mi.medikamente.map(function(x){return [t("Medikament"),[x.name,x.dosierung].filter(Boolean).join(" · ")];}),
    mi.laborwerte.map(function(x){return [t("Laborwert"),x.name+" "+x.wert+(x.einheit?" "+x.einheit:"")];}),
    mi.leistungen.map(function(x){return [t("Leistung"),(x.ziffer?x.ziffer+" ":"")+x.text];}),
    mi.ereignisse.map(function(x){return [ereignisInfo(x.art).label,x.text];}));
  var f=kand.find(function(k){var s=suchNorm(k[1]);return w.some(function(x){return suchTrifft(s,[x]);});});
  return f?f[0]+": "+f[1]:"";
}
/* Volltext: welche Dokumente dieses Hauses haben schon einen (für „noch nicht durchsuchbar“), und Treffer der letzten Suche */
var MED_VT={geladen:false,versucht:false,hh:null,ids:{},q:"",treffer:{}},MED_UHR=null;
async function medVolltextLaden(neu){
  if(!HH)return;
  var hh=HH.id;
  if(MED_VT.hh!==hh){MED_VT.hh=hh;MED_VT.geladen=false;MED_VT.versucht=false;MED_VT.ids={};}   /* anderes Haus, andere Texte (1.37.0) */
  if(MED_VT.versucht&&!neu)return;
  MED_VT.versucht=true;
  try{
    var r=await alleSeiten(function(){return ohnePapierkorb(sb.from("documents").select("id").eq("household_id",hh)).not("volltext","is",null);});
    if(r&&!r.error&&MED_VT.hh===hh){MED_VT.ids={};(r.data||[]).forEach(function(x){MED_VT.ids[x.id]=1;});MED_VT.geladen=true;
      if(route().name==="gesundheit"&&!route().params.doc)render();else suchtextKarteZeigen();}
  }catch(e){}
}
/* ================= Suchtext (1.37.0) =================
   Damit die Suche den Inhalt findet, bekommt jedes mit KI gelesene Dokument seinen Text: günstigstes Modell, im
   Hintergrund, zwei gleichzeitig. Ältere holt der Knopf auf der Dokumente-Seite nach. Ohne KI Abgelegtes bleibt außen vor. */
var ST=stNeu();
function stNeu(){return {reihe:[],aktiv:0,gesamt:0,fertig:0,gut:0,fehler:0,folge:0,hand:false,halt:false,grund:""};}
var ST_NICHT={};   /* in dieser Sitzung gescheitert: nicht noch einmal anbieten */
function suchtextFaellig(d){return !!d&&!!d.storage_path&&!d.ohne_ki&&!d.ki_pending&&(!!d.extracted||!!d.nk_id);}
function suchtextOffen(){
  if(!HH||!MED_VT.geladen||MED_VT.hh!==HH.id)return [];
  return DOCS.filter(function(d){return !istMed(d)&&suchtextFaellig(d)&&!MED_VT.ids[d.id]&&!ST_NICHT[d.id];});
}
function suchtextKarte(){
  if(ST.aktiv&&ST.hand)return '<div class="sug info" style="margin-bottom:12px"><span class="si">'+ic("search")+'</span><div class="sb2">'+
    '<div class="st" role="status">'+tf("{0} von {1} Dokumenten gelesen",ST.fertig,ST.gesamt)+'</div>'+
    '<div class="sa"><button class="btn sm ghost" type="button" data-a="vt-halt"'+(ST.halt?" disabled":"")+'>'+(ST.halt?t("Wird angehalten …"):t("Anhalten"))+'</button></div></div></div>';
  if(ST.aktiv)return "";
  var n=suchtextOffen().length;if(!n)return "";
  return '<div class="sug info" style="margin-bottom:12px"><span class="si">'+ic("search")+'</span><div class="sb2">'+
    '<div class="st">'+tn(n,"{0} Dokument noch nicht voll durchsuchbar","{0} Dokumente noch nicht voll durchsuchbar")+'</div>'+
    '<div class="sa"><button class="btn sm" type="button" data-a="vt-alle">'+ic("sparkles")+' '+t("Jetzt lesen")+'</button></div></div></div>';
}
/* nur die Karte neu, nicht die Seite – sonst verliert die Suche ihren Cursor */
function suchtextKarteZeigen(){
  var e=$("#vtPlatz");if(!e)return;
  var fokus=e.contains(document.activeElement);
  e.innerHTML=suchtextKarte();
  if(fokus){var k=e.querySelector("button:not([disabled])")||$("#dsuche");if(k)try{k.focus({preventScroll:true});}catch(x){}}
}
function suchtextEinreihen(ids,hand){
  if(!HH)return;
  var hh=HH.id;
  (ids||[]).forEach(function(id){
    if(!id||ST.reihe.some(function(x){return x.id===id;}))return;
    ST.reihe.push({id:id,hh:hh});ST.gesamt++;
  });
  if(hand)ST.hand=true;
  for(var frei=2-ST.aktiv;frei>0&&ST.reihe.length&&!ST.halt;frei--){ST.aktiv++;suchtextArbeiter();}
  suchtextKarteZeigen();
}
async function suchtextArbeiter(){
  while(ST.reihe.length&&!ST.halt){
    var x=ST.reihe.shift();
    /* anderes Haus offen: dessen Limit und Kosten nicht belasten – die Karte bietet den Rest wieder an */
    if(!HH||HH.id!==x.hh){ST.gesamt--;continue;}
    try{if(await suchtextEines(x.id))ST.gut++;ST.folge=0;}
    catch(e){
      if(e&&/^(ki_guthaben|limit|budget)$/.test(e.code||"")){ST.halt=true;ST.grund=errMsg(e);break;}
      ST.fehler++;ST_NICHT[x.id]=1;
      if(++ST.folge>=3){ST.halt=true;ST.grund=errMsg(e);}   /* dreimal hintereinander: Verbindung oder KI gestört */
    }
    ST.fertig++;suchtextKarteZeigen();
  }
  if(--ST.aktiv)return;
  var s=ST;ST=stNeu();
  suchtextKarteZeigen();
  if(!s.hand)return;
  if(s.grund)toast((s.gut?tn(s.gut,"{0} Dokument gelesen","{0} Dokumente gelesen")+" · ":"")+s.grund,true);
  else toast(tn(s.gut,"{0} Dokument gelesen","{0} Dokumente gelesen")+(s.fehler?" · "+tn(s.fehler,"{0} ging nicht","{0} gingen nicht"):""),false,null,!s.fehler);
}
async function suchtextEines(id){
  var d=dokById(id);
  if(!suchtextFaellig(d))return false;
  await nkaAbschreiben(d);
  if(MED_VT.hh===d.household_id)MED_VT.ids[id]=1;
  return true;
}
/* PDF abschreiben in Teilen: Mehr als 8 dichte Seiten passen nicht in eine Antwort, der Rest fehlte sonst */
var TEXT_PDF_SEITEN=8;
async function pdfTeile(bytes){
  try{
    var lib=await ladePdfLib(),doc=await lib.PDFDocument.load(bytes),n=doc.getPageCount(),aus=[];
    if(n<=TEXT_PDF_SEITEN)return [bytes];
    for(var i=0;i<n;i+=TEXT_PDF_SEITEN){
      var teil=await lib.PDFDocument.create(),nr=[];
      for(var j=i;j<Math.min(n,i+TEXT_PDF_SEITEN);j++)nr.push(j);
      (await teil.copyPages(doc,nr)).forEach(function(p){teil.addPage(p);});
      aus.push(await teil.save());
    }
    return aus;
  }catch(e){return [bytes];}   /* geschützt oder beschädigt: als Ganzes versuchen */
}
async function pdfText(bytes){
  var teile=await pdfTeile(bytes),aus=[];
  for(var i=0;i<teile.length;i++){
    if(teile[i].length>10*1024*1024)throw hinweisFehler(t("Datei zu groß zum Abschreiben."));
    var b=await edgeRuf(EDGE_EXTRACT,{modus:"text",fileBase64:bytesBase64(teile[i]),mimeType:"application/pdf",lang:curLang});
    aus.push(String(b.text||"").trim());
  }
  return aus.filter(Boolean).join("\n\n").slice(0,200000);
}
function medUnvollstaendig(d){
  if(d.ki_pending)return false;
  return !(d.extracted&&d.extracted.medizin)||(MED_VT.geladen&&!MED_VT.ids[d.id]);
}
function medSuche(q){
  medFilter.q=String(q||"");
  var box=$("#medInhalt");if(box)box.innerHTML=medInhalt();
  clearTimeout(MED_UHR);
  var nq=medFilter.q.trim();if(nq.length<3)return;
  MED_UHR=setTimeout(function(){
    volltextSuche(nq).then(function(ids){
      if(medFilter.q.trim()!==nq)return;
      MED_VT.q=nq;MED_VT.treffer={};ids.forEach(function(id){MED_VT.treffer[id]=1;});
      var b2=$("#medInhalt");if(b2)b2.innerHTML=medInhalt();
    });
  },300);
}
/* Filter Fach/Person/Jahr – gelten für jede Ansicht */
function medGefiltert(){
  return DOCS.filter(istMed).filter(function(d){
    if(medFilter.fach&&d.fachrichtung!==medFilter.fach)return false;
    if(medFilter.person&&d.person_id!==medFilter.person)return false;
    if(medFilter.jahr&&medDatum(d).slice(0,4)!==medFilter.jahr)return false;
    return true;
  });
}
function medNeuesteZuerst(a,b){return medDatum(b).localeCompare(medDatum(a));}
function medSumme(liste){return liste.reduce(function(s,d){return d.betrag!=null?s+Number(d.betrag):s;},0);}
function medGruppe(icon,name,info,inhalt){
  return '<div class="grp"><span class="gi">'+sym(icon)+'</span>'+esc(name)+'<span class="gn">'+esc(info)+'</span></div><section class="card">'+inhalt+'</section>';
}
function medGruppenInfo(liste){var s=medSumme(liste);return tf("{0} Dok.",liste.length)+(s>0?" · "+eur0(s):"");}
/* Arzt/Praxis als Schlüssel: Titel, Initialen und Satzzeichen egal („Dr. med. A. Meier“ = „Praxis Meier“) */
var ARZT_FUELL={dr:1,med:1,dent:1,prof:1,dipl:1,univ:1,praxis:1,herr:1,frau:1,und:1,kollegen:1,
  arztpraxis:1,zahnarztpraxis:1,gemeinschaftspraxis:1,praxisgemeinschaft:1,zahnarzt:1,zahnaerztin:1,zahnärztin:1,mvz:1,gmbh:1,facharzt:1,fachaerztin:1,fachärztin:1};
function arztSchluessel(a){return artText(a).trim().split(" ").filter(function(w){return w.length>1&&!ARZT_FUELL[w];}).join(" ");}
/* Dieselbe Praxis in zwei Schreibweisen („Zahnmedicus, J. Qualen, Bad Nauheim“ / „Zahnarztpraxis Dr. J. Qualen, Bad Nauheim“):
   alle Wörter der kürzeren Angabe stecken in der längeren (mindestens zwei). Verschiedene Ärzte
   gleichen Namens im selben Ort bleiben getrennt, weil sich die Vornamen unterscheiden. */
function arztGleich(a,b){
  if(!a||!b)return false;if(a===b)return true;
  var x=a.split(" "),y=b.split(" ");if(x.length>y.length){var z=x;x=y;y=z;}
  return x.length>=2&&x.every(function(w){return y.indexOf(w)>=0;});
}
/* Bekannte Praxen des Haushalts für die KI (gleiche Schreibweise beim nächsten Dokument), neueste zuerst */
function bekannteAerzte(){
  var aus=[],schl=[];
  DOCS.filter(function(d){return d.bereich==="medizin"&&d.arzt;}).sort(medNeuesteZuerst).forEach(function(d){
    var k=arztSchluessel(d.arzt);if(!k||schl.some(function(s){return arztGleich(s,k);}))return;
    schl.push(k);aus.push(String(d.arzt).slice(0,120));
  });
  return aus.slice(0,30);
}
/* Dokumente je Praxis, neueste zuerst; dieselbe Praxis in zwei Schreibweisen ist eine Gruppe */
function medArztGruppen(liste){
  var gr={},keys=[];
  liste.slice().sort(medNeuesteZuerst).forEach(function(d){
    var k=arztSchluessel(d.arzt)||"~",gleich=keys.find(function(x){return x!=="~"&&arztGleich(x,k);})||k;
    if(!gr[gleich]){gr[gleich]=[];keys.push(gleich);}
    gr[gleich].push(d);
  });
  return keys.map(function(k){return gr[k];});
}
function medInhalt(){
  var liste=medGefiltert(),q=medFilter.q.trim();
  if(q){
    var vt=MED_VT.q===q?MED_VT.treffer:{};
    var tr=liste.filter(function(d){return medTreffer(d,q)||vt[d.id];}).sort(medNeuesteZuerst);
    return tr.length?'<section class="card">'+tr.map(function(d){return medZeile(d,medFundstelle(d,q)||(vt[d.id]&&!medTreffer(d,q)?t("im Text des Dokuments"):""));}).join("")+'</section>'
      :'<section class="card"><p class="hint">'+tf("Nichts gefunden für „{0}“.",esc(q))+'</p></section>';
  }
  if(!liste.length)return '<section class="card"><p class="hint">'+t("Keine Dokumente für diese Auswahl.")+'</p></section>';
  var a=medFilter.ansicht,gr={},keys=[];
  function dazu(k,d){if(!gr[k]){gr[k]=[];keys.push(k);}gr[k].push(d);}
  if(a==="aerzte"){
    return medArztGruppen(liste).map(function(l){
      var d0=l[0],fa=fachInfo(d0.fachrichtung||"sonstiges");
      return medGruppe(fa.icon,d0.arzt||t("Ohne Arztangabe"),medGruppenInfo(l)+" · "+tf("zuletzt {0}",fmtDate(medDatum(d0))),l.map(function(d){return medZeile(d);}).join(""));
    }).join("");
  }
  if(a==="art"){
    liste.forEach(function(d){dazu(MEDTYP[d.med_typ]?d.med_typ:"sonstiges",d);});
    return Object.keys(MEDTYP).filter(function(k){return gr[k];}).map(function(k){
      var mt=medTypInfo(k),l=gr[k].sort(medNeuesteZuerst);
      return medGruppe(mt.icon,mt.label,medGruppenInfo(l),l.map(function(d){return medZeile(d);}).join(""));
    }).join("");
  }
  if(a==="ereignisse")return medEreignisListe(liste);
  /* Zeitleiste: nach Jahren, neueste oben */
  liste.slice().sort(medNeuesteZuerst).forEach(function(d){dazu(medDatum(d).slice(0,4)||"–",d);});
  return keys.map(function(j){var l=gr[j];return medGruppe("calendar",j,medGruppenInfo(l),l.map(function(d){return medZeile(d);}).join(""));}).join("");
}
/* Ereignisse, Diagnosen, Medikamente, Laborwerte über alle (gefilterten) Dokumente */
function medEreignisListe(liste){
  var f=medFilter.ereignis,zeilen=[];
  liste.forEach(function(d){
    var mi=medInfo(d),dat=medDatum(d),wer=[d.arzt,personName(d.person_id)].filter(Boolean).join(" · ");
    if(f==="medikamente")mi.medikamente.forEach(function(x){zeilen.push({datum:dat,icon:"kapsel",text:x.name+(x.dosierung?" · "+x.dosierung:""),info:[x.wirkstoff,wer].filter(Boolean).join(" · "),d:d});});
    else if(f==="laborwerte")mi.laborwerte.forEach(function(x){zeilen.push({datum:dat,icon:x.auffaellig?"alert":"kolben",text:x.name+": "+x.wert+(x.einheit?" "+x.einheit:""),
      info:[x.referenz?tf("Referenz {0}",x.referenz):"",x.auffaellig?t("auffällig"):"",wer].filter(Boolean).join(" · "),d:d});});
    else if(f==="diagnosen")mi.diagnosen.forEach(function(x){zeilen.push({datum:dat,icon:"klemmbrett",text:x.text,info:[x.icd,wer].filter(Boolean).join(" · "),d:d});});
    else medEreignisse(d).forEach(function(e){if(!f||e.art===f)zeilen.push({datum:e.datum,icon:ereignisInfo(e.art).icon,text:e.text,info:[ereignisInfo(e.art).label,wer].filter(Boolean).join(" · "),d:d});});
  });
  if(!zeilen.length)return '<section class="card"><p class="hint">'+t("Keine Einträge für diese Auswahl.")+'</p></section>';
  zeilen.sort(function(a,b){return String(b.datum).localeCompare(String(a.datum));});
  var gr={},keys=[];
  zeilen.forEach(function(z){var j=String(z.datum).slice(0,4)||"–";if(!gr[j]){gr[j]=[];keys.push(j);}gr[j].push(z);});
  return keys.map(function(j){
    return medGruppe("calendar",j,tn(gr[j].length,"{0} Eintrag","{0} Einträge"),gr[j].map(function(z){
      return '<button class="drow3" data-a="med-open" data-id="'+z.d.id+'"><span class="di">'+sym(z.icon)+'</span>'+
        '<span class="db"><span class="dn">'+esc(z.text)+'</span><span class="dm"><span>'+fmtDate(z.datum)+'</span>'+(z.info?'<span>'+esc(z.info)+'</span>':"")+'</span></span>'+
        '<span class="go">'+ic("right",16)+'</span></button>';
    }).join(""));
  }).join("");
}
function viewGesundheit(){
  var p=route().params;
  if(p.doc){var d=dokById(p.doc);if(d)return medDetail(d);}
  var meds=DOCS.filter(istMed);
  if(!meds.length){
    return zurueck("#/dokumente",t("Dokumente"))+seitenTitel(t("Gesundheit"))+
      '<section class="card"><div class="empty"><div class="ei">'+ic("health",28)+'</div>'+
      '<h2>'+t("Noch keine Arztdokumente")+'</h2>'+
      '<p>'+t("Lade eine Arztrechnung oder einen Befund hoch. All-Home erkennt Fachrichtung, Arzt und Betrag selbst – und erklärt dir auf Wunsch, was abgerechnet wurde.")+'</p>'+
      '<div class="factions" style="margin-top:12px"><button class="btn" data-a="scan" data-med="1">'+ic("camera")+' '+t("Arztdokument scannen")+'</button>'+
      '<button class="btn ghost" data-a="datei-waehlen">'+ic("folder")+' '+t("Datei auswählen")+'</button></div></div></section>';
  }
  medVolltextLaden();
  var jahr=todayISO().slice(0,4);
  var kostenJahr=meds.reduce(function(s,d){return (d.betrag!=null&&medDatum(d).slice(0,4)===jahr)?s+Number(d.betrag):s;},0);
  var kostenGes=medSumme(meds),offen=meds.filter(medUnvollstaendig);
  /* Filter nur mit den Werten, die wirklich vorkommen */
  var faecher={},jahre={},arten={};
  meds.forEach(function(d){
    if(d.fachrichtung)faecher[d.fachrichtung]=1;
    var j=medDatum(d).slice(0,4);if(/^\d{4}$/.test(j))jahre[j]=1;
    medEreignisse(d).forEach(function(e){arten[e.art]=1;});
  });
  var nFilt=(medFilter.fach?1:0)+(medFilter.person?1:0)+(medFilter.jahr?1:0);
  var ansichten=[["zeit",t("Zeitleiste")],["aerzte",t("Ärzte")],["art",t("Art")],["ereignisse",t("Ereignisse")]];
  var evOpts=[["",t("Alle Ereignisse")],["diagnosen",t("Diagnosen")],["medikamente",t("Medikamente")],["laborwerte",t("Laborwerte")]]
    .concat(Object.keys(MED_EREIGNIS).filter(function(k){return arten[k];}).map(function(k){return [k,ereignisInfo(k).label];}));
  return zurueck("#/dokumente",t("Dokumente"))+seitenTitel(t("Gesundheit"))+
    (Math.abs(kostenJahr-kostenGes)<0.005
      ?'<div class="kpis eins"><div class="kpi"><div class="kl">'+tf("Arztkosten {0}",jahr)+'</div><div class="kv">'+eur0(kostenJahr)+'</div><div class="ks">'+tn(meds.length,"{0} Dokument","{0} Dokumente")+'</div></div></div>'
      :'<div class="kpis">'+
        '<div class="kpi"><div class="kl">'+tf("Arztkosten {0}",jahr)+'</div><div class="kv">'+eur0(kostenJahr)+'</div></div>'+
        '<div class="kpi"><div class="kl">'+t("Gesamt erfasst")+'</div><div class="kv">'+eur0(kostenGes)+'</div><div class="ks">'+tn(meds.length,"{0} Dokument","{0} Dokumente")+'</div></div>'+
      '</div>')+
    (offen.length?'<div class="sug info" style="margin-bottom:14px"><span class="si">'+ic("search")+'</span><div class="sb2">'+
      '<div class="st">'+tn(offen.length,"{0} Dokument noch nicht voll durchsuchbar","{0} Dokumente noch nicht voll durchsuchbar")+'</div>'+
      '<div class="sx">'+t("Diagnosen, Ereignisse und Volltext nachholen (KI).")+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="med-nachholen">'+t("Jetzt lesen")+'</button></div></div></div>':"")+
    '<div class="filt dsrow"><input class="inp" id="msuche" type="search" value="'+esc(medFilter.q)+'" placeholder="'+esc(t("Arzt, Diagnose, Leistung …"))+'" aria-label="'+esc(t("Gesundheit durchsuchen"))+'" autocomplete="off">'+
      '<button class="btn ghost medfk'+(medFilter.offen||nFilt?" on":"")+'" data-a="med-filter" aria-expanded="'+(!!medFilter.offen)+'" aria-label="'+esc(t("Filter"))+'">'+ic("trichter")+(nFilt?'<span class="medfz">'+nFilt+'</span>':"")+'</button></div>'+
    '<div class="langrow dokf medtabs">'+ansichten.map(function(a){
      return '<button class="lb'+(medFilter.ansicht===a[0]?" on":"")+'" data-a="med-ansicht" data-k="'+a[0]+'">'+a[1]+'</button>';
    }).join("")+'</div>'+
    '<div class="filt medfilt">'+
      (medFilter.ansicht==="ereignisse"?'<select class="sel voll" id="mfEreignis" aria-label="'+esc(t("Ereignisse"))+'">'+evOpts.map(function(o){
        return '<option value="'+o[0]+'"'+(medFilter.ereignis===o[0]?" selected":"")+'>'+esc(o[1])+'</option>';}).join("")+'</select>':"")+
      (!medFilter.offen?"":'<select class="sel" id="mfFach" aria-label="'+esc(t("Fachrichtung"))+'">'+
        '<option value="">'+t("Fach")+'</option>'+
        Object.keys(faecher).map(function(f){
          return '<option value="'+f+'"'+(medFilter.fach===f?" selected":"")+'>'+esc(fachInfo(f).label)+'</option>';
        }).join("")+'</select>'+
      (PERSONS.length?'<select class="sel" id="mfPerson" aria-label="'+esc(t("Patient"))+'">'+
        '<option value="">'+t("Patient")+'</option>'+
        PERSONS.map(function(p){return '<option value="'+p.id+'"'+(medFilter.person===p.id?" selected":"")+'>'+esc(p.name)+'</option>';}).join("")+
      '</select>':"")+
      '<select class="sel" id="mfJahr" aria-label="'+esc(t("Jahr"))+'">'+
        '<option value="">'+t("Jahr")+'</option>'+
        Object.keys(jahre).sort().reverse().map(function(j){
          return '<option value="'+j+'"'+(medFilter.jahr===j?" selected":"")+'>'+j+'</option>';
        }).join("")+'</select>')+
    '</div>'+
    '<div id="medInhalt">'+medInhalt()+'</div>'+
    '<div class="factions" style="margin-top:18px">'+
      '<button class="btn" data-a="scan" data-med="1" data-person="'+esc(medFilter.person||"")+'">'+ic("camera")+' '+t("Arztdokument scannen")+'</button>'+
      '<button class="btn ghost" data-a="datei-waehlen">'+ic("folder")+' '+t("Datei auswählen")+'</button>'+
      (kostenGes>0?'<button class="btn ghost" data-a="med-csv">'+ic("doc")+' '+t("Steuerübersicht (CSV)")+'</button>':"")+
      '<button class="btn ghost" data-a="pers-verw">'+ic("user")+' '+t("Personen verwalten")+'</button>'+
    '</div>';
}
function medZeile(d,fund){
  var mt=medTypInfo(d.med_typ),pn=personName(d.person_id);
  var beh=aiExt(d,"behandlung");
  return blickZeile(d,"med-open",
    '<span class="di">'+sym(mt.icon)+'</span>'+
    '<span class="db"><span class="dn">'+esc(aiVal(d,"titel")||d.arzt||mt.label)+'</span>'+
    '<span class="dm"><span>'+mt.label+'</span>'+
      (pn?'<span>'+sym("user")+' '+esc(pn)+'</span>':"")+
      '<span>'+fmtDate(medDatum(d))+'</span>'+
      (d.betrag!=null?'<span><b>'+eur(d.betrag)+'</b></span>':"")+
    '</span>'+(fund?'<span class="dm"><span>'+sym("search")+' '+esc(fund)+'</span></span>':(beh?'<span class="dm"><span>'+esc(beh)+'</span></span>':""))+'</span>');
}
/* ---- Strukturierte Angaben im Detail ---- */
function medStrukturKarte(d){
  var mi=medInfo(d);
  if(!mi.da)return '<div class="sug info" style="margin-top:14px"><span class="si">'+ic("search")+'</span><div class="sb2">'+
    '<div class="st">'+t("Diagnosen und Ereignisse noch nicht ausgelesen")+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="med-nachholen" data-id="'+d.id+'">'+t("Jetzt lesen")+'</button></div></div></div>';
  var teile=[];
  if(mi.diagnosen.length)teile.push('<div class="mgrp">'+sym("klemmbrett")+' '+t("Diagnosen")+'</div>'+mi.diagnosen.map(function(x){
    return '<div class="cause"><b>'+esc(x.text)+'</b>'+(x.icd?' <span class="pill">'+esc(x.icd)+'</span>':"")+'</div>';}).join(""));
  if(mi.ereignisse.length)teile.push('<div class="mgrp">'+sym("calendar")+' '+t("Ereignisse")+'</div>'+mi.ereignisse.map(function(x){
    var ei=ereignisInfo(x.art);return '<div class="cause"><b>'+sym(ei.icon)+' '+esc(x.text)+'</b><div class="hint">'+esc([x.datum?fmtDate(x.datum):"",ei.label].filter(Boolean).join(" · "))+'</div></div>';}).join(""));
  if(mi.medikamente.length)teile.push('<div class="mgrp">'+sym("kapsel")+' '+t("Medikamente")+'</div>'+mi.medikamente.map(function(x){
    return '<div class="cause"><b>'+esc(x.name)+'</b>'+((x.wirkstoff||x.dosierung)?'<div class="hint">'+esc([x.wirkstoff,x.dosierung].filter(Boolean).join(" · "))+'</div>':"")+'</div>';}).join(""));
  if(mi.laborwerte.length)teile.push('<div class="mgrp">'+sym("kolben")+' '+t("Laborwerte")+'</div>'+mi.laborwerte.map(function(x){
    return '<div class="cause'+(x.auffaellig?" auff":"")+'"><b>'+esc(x.name)+': '+esc(x.wert)+(x.einheit?" "+esc(x.einheit):"")+'</b>'+(x.auffaellig?' <span class="pill warnp">'+t("auffällig")+'</span>':"")+
      (x.referenz?'<div class="hint">'+tf("Referenz {0}",esc(x.referenz))+'</div>':"")+'</div>';}).join(""));
  if(mi.leistungen.length)teile.push('<div class="mgrp">'+sym("beleg")+' '+t("Leistungen")+'</div>'+mi.leistungen.map(function(x){
    return '<div class="cause"><b>'+(x.ziffer?esc(x.ziffer)+" · ":"")+esc(x.text)+'</b>'+(x.betrag!=null?'<div class="hint">'+eur(x.betrag)+'</div>':"")+'</div>';}).join(""));
  if(mi.folgetermin)teile.push('<div class="mgrp">'+sym("calendar")+' '+t("Folgetermin")+'</div><div class="cause"><b>'+fmtDate(mi.folgetermin)+'</b></div>');
  if(!teile.length)return "";
  return '<div class="sect">'+t("Medizinische Angaben")+'</div><section class="card">'+teile.join("")+'</section>';
}
/* ---- Nachholen: Diagnosen/Ereignisse (KI) und Volltext für ältere Arztdokumente ----
   Nur extracted.medizin wird ergänzt – von Hand geänderte Felder (Arzt, Datum, Patient …) bleiben. */
var MED_NACH=false;
async function medNachholen(ids){
  if(MED_NACH)return;
  var liste=DOCS.filter(function(d){return istMed(d)&&(ids?ids.indexOf(d.id)>=0:medUnvollstaendig(d));});
  if(!liste.length)return;
  MED_NACH=true;var fertig=0,abbruch=null;
  nkArbeit(t("Dokumente werden vorbereitet …"));
  try{
    for(var i=0;i<liste.length&&!abbruch;i++){
      var d=liste[i];
      nkArbeitText(liste.length>1?tf("Dokument {0} von {1} wird erschlossen …",i+1,liste.length):t("All-Home liest das Dokument … (10–30 Sek.)"));
      try{
        var bild=(d.weitere_seiten||[]).length||/^image\//.test(d.mime_type||""),bilder=null,pdf=null;
        if(bild)bilder=await bilderDesDokuments(d);
        else{var dl=await sb.storage.from(BUCKET).download(d.storage_path);if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));pdf=new Uint8Array(await dl.data.arrayBuffer());}
        if(!(d.extracted&&d.extracted.medizin)){
          var body={model:kiStufe(),lang:curLang};
          if(pdf){if(pdf.length>14*1024*1024)throw hinweisFehler(t("Datei zu groß für die Analyse (max. ca. 14 MB)."));body.fileBase64=bytesBase64(pdf);body.mimeType="application/pdf";}
          else{body.bilder=bilderFuerKi(bilder.slice(0,SCAN_KI_SEITEN));body.mimeType="image/jpeg";}
          var ext=(await edgeRuf(EDGE_EXTRACT,body)).dokument||{};
          var neu=Object.assign({},d.extracted||{},{medizin:(ext.medizin&&typeof ext.medizin==="object")?ext.medizin:{}});
          if(!neu.behandlung&&ext.behandlung)neu.behandlung=ext.behandlung;
          var r=await sb.from("documents").update({extracted:neu}).eq("id",d.id);if(r.error)throw r.error;
        }
        if(!MED_VT.ids[d.id]){if(bilder)await volltextHolen(d.id,bilder,"");else await volltextAusPdf(d.id,pdf);}
        fertig++;
      }catch(x){if(x&&(x.code==="ki_guthaben"||x.code==="limit"||x.code==="budget"))abbruch=errMsg(x);}
    }
    await ladeDaten();MED_VT.versucht=false;await medVolltextLaden(true);
  }finally{MED_NACH=false;closeModal(true);render();}
  if(abbruch)toast(abbruch,true);
  else toastOk(tn(fertig,"{0} Dokument erschlossen","{0} Dokumente erschlossen"));
}
/* ---- Detail eines Arztdokuments ---- */
function medDetail(d){
  uebersetzeDok(d.id).then(function(ok){if(ok)render();});
  var fa=fachInfo(d.fachrichtung||"sonstiges"),mt=medTypInfo(d.med_typ);
  return kopfLeiste(zurueck("#/gesundheit",t("Gesundheit")),kopfKnopf("med-edit",d.id,"pencil",t("Bearbeiten"))+kopfKnopf("med-menue",d.id,"more",t("Weitere Aktionen"),true))+
    '<div class="top" style="margin-bottom:12px"><div>'+
      '<div class="greet">'+sym(fa.icon)+' '+esc(fa.label)+' · '+mt.label+'</div>'+
      '<h1 class="hh">'+esc(aiVal(d,"titel")||d.arzt||mt.label)+'</h1>'+
    '</div></div>'+
    '<section class="card"><div class="kvl">'+
      (d.arzt?kv(t("Arzt / Praxis"),esc(d.arzt)):"")+
      (d.person_id?kv(t("Patient"),esc(personName(d.person_id)||"–")):"")+
      kv(t("Behandlungsdatum"),fmtDate(medDatum(d)))+
      (d.betrag!=null?kv(t("Betrag"),eur(d.betrag)):"")+
      (aiExt(d,"behandlung")?kv(t("Behandlung"),esc(aiExt(d,"behandlung"))):"")+
    '</div>'+
    (aiVal(d,"zusammenfassung")?'<p style="margin-top:12px">'+esc(aiVal(d,"zusammenfassung"))+'</p>':"")+
    '</section>'+
    '<div class="medoeff"><button class="btn full lg" type="button" data-a="d-view" data-id="'+esc(d.id)+'">'+ic("doc")+' '+t("Öffnen")+'</button>'+dokLeiste(d)+'</div>'+
    medStrukturKarte(d);
}
/* ---- Bestätigung nach dem Einlesen eines Arztdokuments ---- */
function medReviewKarte(d){
  var fa=fachInfo(d.fachrichtung||"sonstiges"),mt=medTypInfo(d.med_typ);
  var ext=d.extracted||{};
  var vorschlag=ext.vertragspartner||null;
  return '<section class="card">'+
    '<div class="sug good"><span class="si">'+sym(fa.icon)+'</span><div class="sb2">'+
      '<div class="st">'+t("Arztdokument erkannt")+'</div>'+
      '<div class="sx">'+esc(fa.label)+' · '+mt.label+(d.arzt?' · '+esc(d.arzt):"")+
        (d.betrag!=null?' · <b>'+eur(d.betrag)+'</b>':"")+'</div>'+
    '</div></div>'+
    (aiExt(d,"behandlung")?'<p style="margin:14px 0 0">'+esc(aiExt(d,"behandlung"))+'</p>':"")+
    (vorschlag&&!d.person_id?'<div class="sug info" style="margin-top:12px"><span class="si">'+ic("user")+'</span><div class="sb2">'+
      '<div class="st">'+tf("Patient laut Dokument: {0}",esc(vorschlag))+'</div>'+
      '<div class="sa"><button class="btn" data-a="med-person-neu" data-id="'+d.id+'" data-name="'+esc(vorschlag)+'">'+
        tf(personMitNamen(vorschlag)?"„{0}“ zuordnen":"„{0}“ als Person anlegen",esc(vorschlag))+'</button></div></div></div>':"")+
    /* Bestätigung nach dem Zuordnen – statt des Knopfs */
    (d.person_id&&personById(d.person_id)?'<div class="sug good" style="margin-top:12px"><span class="si">'+ic("user")+'</span><div class="sb2">'+
      '<div class="st">'+tf("Patient: {0}",esc(personById(d.person_id).name))+' '+sym("check")+'</div></div></div>':"")+
    '<div class="factions" style="margin-top:16px">'+
      '<button class="btn" data-a="med-edit" data-id="'+d.id+'">'+ic("pencil")+' '+t("Prüfen / anpassen")+'</button>'+
      '<button class="btn ghost" data-a="rv-med-ok" data-id="'+d.id+'">'+ic("check")+' '+t("So ablegen")+'</button>'+
    '</div></section>';
}
/* ---- Arztdokument bearbeiten ---- */
function medFormular(id){
  var d=dokById(id);if(!d)return;
  var fachOpts=Object.keys(FACH).map(function(f){return [f,fachInfo(f).label];});
  var typOpts=Object.keys(MEDTYP).map(function(k){return [k,medTypInfo(k).label];});
  var persOpts=[["",""+t("keine")]].concat(PERSONS.map(function(p){return [p.id,p.name];}));
  openModal('<h2 class="mhead">'+ic("pencil")+' '+t("Arztdokument bearbeiten")+'</h2>'+
    '<form id="medForm" novalidate data-id="'+id+'">'+
    fld(t("Titel"),inp("m_titel",d.titel||""))+
    '<div class="two">'+
      fld(t("Fachrichtung"),sel("m_fach",fachOpts,d.fachrichtung||"sonstiges"))+
      fld(t("Dokumentart"),sel("m_typ",typOpts,d.med_typ||"sonstiges"))+
    '</div>'+
    fld(t("Arzt / Praxis / Klinik"),inp("m_arzt",d.arzt||""))+
    '<div class="two">'+
      fld(t("Behandlungsdatum"),inp("m_datum",d.behandlungsdatum||d.doc_date||"","date"))+
      fld(t("Betrag (€)"),inp("m_betrag",d.betrag==null?"":d.betrag,"number",' step="0.01" min="0"'))+
    '</div>'+
    fld(t("Patient"),sel("m_person",persOpts,d.person_id||""))+
    fld(t("Behandlung / Anlass"),'<textarea class="inp" id="m_beh" rows="2">'+esc((d.extracted&&d.extracted.behandlung)||"")+'</textarea>')+
    '<div class="factions">'+
      '<button class="btn lg" type="submit">'+ic("check")+' '+t("Speichern")+'</button>'+
      '<button class="btn ghost" type="button" data-a="med-tovertrag" data-id="'+id+'">'+ic("rueck")+' '+t("Kein Arztdokument")+'</button>'+
      '<button class="btn ghost" type="button" data-a="modal-close">'+t("Abbrechen")+'</button>'+
    '</div></form>');
}
async function medSpeichern(id){
  var d=dokById(id);if(!d)return;
  var ext=Object.assign({},d.extracted||{});
  if(zahlFehlt(["m_betrag"])){toast(t("Bitte eine Zahl eingeben, z. B. 9,90."),true);return;}
  ext.behandlung=val("m_beh")||null;
  try{
    var r=await sb.from("documents").update({
      titel:val("m_titel")||null,fachrichtung:val("m_fach")||"sonstiges",
      med_typ:val("m_typ")||"sonstiges",arzt:val("m_arzt")||null,
      behandlungsdatum:val("m_datum")||null,betrag:valNum("m_betrag"),
      person_id:val("m_person")||null,extracted:ext,bereich:"medizin"
    }).eq("id",id);
    if(r.error)throw r.error;
    REVIEW=null;closeModal(true);await ladeDaten();go("#/gesundheit?doc="+id);
    toastOk(t("Gespeichert"));
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
async function medZuVertrag(id){
  try{
    var r=await sb.from("documents").update({bereich:"vertrag"}).eq("id",id);
    if(r.error)throw r.error;
    REVIEW=null;closeModal(true);await ladeDaten();go("#/vertraege");
    toastOk(t("Zurück in die Dokumente verschoben"));
  }catch(e){toast(t("Verschieben fehlgeschlagen")+": "+errMsg(e),true);}
}
/* ---- Personen (nur im Gesundheits-Bereich) ---- */
function personenVerwalten(){
  openModal('<h2 class="mhead">'+ic("user")+' '+t("Personen")+'</h2>'+

    (PERSONS.length?'<div class="mlist" style="margin-bottom:18px">'+PERSONS.map(function(p){
      var n=DOCS.filter(function(d){return d.person_id===p.id;}).length,nv=CONTRACTS.filter(function(c){return c.person_id===p.id;}).length;
      return '<div class="mrow2"><span class="mi">'+ic("user",18)+'</span>'+
        '<span class="mt2"><b>'+esc(p.name)+'</b><small>'+(nv?tn(nv,"{0} Vertrag","{0} Verträge")+' · ':"")+tf("{0} Dok.",n)+'</small></span>'+
        '<button class="ibtn" data-a="pers-del" data-id="'+p.id+'" aria-label="'+esc(t("Löschen"))+'">'+ic("trash",16)+'</button></div>';
    }).join("")+'</div>':(TEIL_FEHLT.personen?teilFehltHtml("personen"):'<p class="hint" style="margin:0 4px 18px">'+t("Noch keine Personen.")+'</p>'))+
    '<form id="persForm" novalidate>'+
      fld(t("Neue Person"),inp("p_name","","text",' placeholder="'+t("Name")+'"'))+
      '<div class="factions"><button class="btn" type="submit">'+ic("plus")+' '+t("Anlegen")+'</button>'+
      '<button class="btn ghost" type="button" data-a="modal-close">'+t("Schließen")+'</button></div>'+
    '</form>');
}
/* Vergleichsform eines Namens: „Kajs, Stanislav“, „Herr Stanislav Kajs“ und „stanislav kajs“ sind dieselbe Person */
function personSchluessel(name){
  var s=String(name||"").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss");
  if(s.normalize)s=s.normalize("NFD").replace(/[̀-ͯ]/g,"");
  return s.replace(/[^a-z0-9а-яё]+/g," ").split(" ").filter(function(w){return w&&!/^(herr|frau|dr|prof|med|dipl)$/.test(w);}).sort().join(" ");
}
function personMitNamen(name){
  var k=personSchluessel(name);if(!k)return null;
  return PERSONS.find(function(p){return personSchluessel(p.name)===k;})||null;
}
/* Name aus Ausweis oder Vertrag → bekannte Person: gleicher Name, sonst alle Wörter der Person im Namen (Zweitname, Geburtsname) */
function personZuName(name){
  var p=personMitNamen(name);if(p)return p;
  var w=personSchluessel(name).split(" ").filter(Boolean);if(w.length<2)return null;
  var treffer=PERSONS.filter(function(x){var pw=personSchluessel(x.name).split(" ").filter(Boolean);return pw.length>=2&&pw.every(function(v){return w.indexOf(v)>=0;});});
  return treffer.length===1?treffer[0]:null;
}
function personNameAusExt(ext){var d=(ext&&ext.details)||{};return String(d.inhaber||"").trim().slice(0,80);}
var AUSWEIS_ARTEN={personalausweis:1,reisepass:1,fuehrerschein:1};
/* Angabe der KI (butler-extract v27): welcher Teil eines Dokuments eine Datei ist */
function kennungNorm(k){var x=String(k==null?"":k).toUpperCase().replace(/[^A-Z0-9]/g,"");return x.length>=4?x:"";}
function seiteVonDok(d){
  var q=d&&d.extracted&&d.extracted.seite;if(!q||typeof q!=="object")return null;
  var teil=String(q.teil||"").toLowerCase();if(!/^(vorderseite|rueckseite|seite|ganz)$/.test(teil))return null;
  var nr=Math.floor(Number(q.nr)),von=Math.floor(Number(q.von));
  return {teil:teil,nr:nr>0?nr:null,von:von>0?von:null,kennung:kennungNorm(q.kennung)};
}
function zeitAbstand(a,b){return Math.abs(new Date(a.created_at).getTime()-new Date(b.created_at).getTime());}
/* Nur einzelne Fotos werden angehängt (die Seitenansicht zeigt Bilder); Nebenkosten und Arztdokumente bleiben, wie sie sind */
function seitenTauglich(x){return !!x&&!istMed(x)&&/^image\//.test(x.mime_type||"")&&!(x.weitere_seiten||[]).length&&!x.nk_id&&!x.ki_pending;}
function vertraegeVertraeglich(liste){var c=liste.map(function(x){return x.contract_id;}).filter(Boolean);return c.every(function(v){return v===c[0];});}
/* Was laut KI zusammengehört → {vorne, seiten:[…], hinten (= erste weitere Seite), ki:true} */
function kiSeitenPartner(d){
  if(!seitenTauglich(d))return null;
  var q=seiteVonDok(d);if(!q||q.teil==="ganz")return null;
  if(q.teil==="vorderseite"||q.teil==="rueckseite"){
    /* Karte/Ausweis: Gegenstück mit gleicher Kennung (bis 7 Tage) oder gleicher Art kurz davor/danach (30 Min.) */
    var gegen=q.teil==="vorderseite"?"rueckseite":"vorderseite",art=artFuerDok(d);
    var kand=DOCS.filter(function(x){
      if(x.id===d.id||!seitenTauglich(x))return false;
      var qx=seiteVonDok(x);if(!qx||qx.teil!==gegen)return false;
      if(q.kennung&&qx.kennung&&q.kennung!==qx.kennung)return false;
      var gleich=!!(q.kennung&&q.kennung===qx.kennung);
      if(gleich?zeitAbstand(x,d)>7*864e5:(artFuerDok(x)!==art||zeitAbstand(x,d)>30*60000))return false;
      return vertraegeVertraeglich([d,x]);
    });
    kand.sort(function(a,b){return zeitAbstand(a,d)-zeitAbstand(b,d);});
    var perKennung=kand.filter(function(x){var qx=seiteVonDok(x);return !!(q.kennung&&qx.kennung===q.kennung);});
    if(perKennung.length)kand=perKennung;
    else{
      /* Nur über Art und Zeit: zwei Ausweise auf einmal hochgeladen wären nicht zu unterscheiden –
         dann nichts vorschlagen. Eindeutig heißt: genau ein Gegenstück, und das hat keine zweite passende Seite */
      /* Seiten, die über ihre Kennung schon ein eigenes Gegenstück haben, sind vergeben */
      var vergeben=function(y,ausser){var qy=seiteVonDok(y);if(!qy||!qy.kennung)return false;
        var gg=qy.teil==="vorderseite"?"rueckseite":"vorderseite";
        return DOCS.some(function(z){var qz=seiteVonDok(z);return z.id!==y.id&&z.id!==ausser&&seitenTauglich(z)&&!!qz&&qz.teil===gg&&qz.kennung===qy.kennung;});};
      kand=kand.filter(function(x){return !vergeben(x,d.id);});
      if(kand.length!==1)return null;
      var x0=kand[0],qx0=seiteVonDok(x0);
      var rivalen=DOCS.filter(function(y){
        if(y.id===d.id||y.id===x0.id||!seitenTauglich(y))return false;
        var qy=seiteVonDok(y);if(!qy||qy.teil!==q.teil)return false;
        if(qy.kennung&&qx0.kennung&&qy.kennung!==qx0.kennung)return false;
        if(vergeben(y,x0.id))return false;
        return artFuerDok(y)===art&&zeitAbstand(y,x0)<=30*60000;
      });
      if(rivalen.length)return null;
    }
    if(!kand[0])return null;
    var v=q.teil==="vorderseite"?d:kand[0],h=q.teil==="vorderseite"?kand[0]:d;
    return {vorne:v,seiten:[h],hinten:h,ki:true};
  }
  /* Einzelseiten eines Schreibens: gleiche Kennung, höchstens 2 Stunden auseinander, nach Seitenzahl geordnet */
  if(!q.kennung)return null;
  var gruppe=DOCS.filter(function(x){
    if(!seitenTauglich(x))return false;
    var qx=seiteVonDok(x);return !!qx&&qx.teil==="seite"&&qx.kennung===q.kennung&&zeitAbstand(x,d)<=2*3600000;
  });
  if(gruppe.length<2||!vertraegeVertraeglich(gruppe))return null;
  var nrs=gruppe.map(function(x){return seiteVonDok(x).nr;}).filter(Boolean);
  if(nrs.some(function(n,i){return nrs.indexOf(n)!==i;}))return null;   /* dieselbe Seite doppelt: nicht raten */
  gruppe.sort(function(a,b){return ((seiteVonDok(a).nr||999)-(seiteVonDok(b).nr||999))||(new Date(a.created_at)-new Date(b.created_at));});
  return {vorne:gruppe[0],seiten:gruppe.slice(1),hinten:gruppe[1],ki:true,schreiben:true};
}
function rueckseitePartner(d){
  var k=kiSeitenPartner(d);if(k)return k;
  return nameSeitenPartner(d);
}
/* Ältere Dokumente ohne KI-Angabe: Vorder- und Rückseite eines Ausweises – gleiche Art, beides Bilder, kurz nacheinander
   abgelegt, genau eins mit Namen (vorne) und eins ohne (hinten), die Rückseite ist ein einzelnes Bild */
function nameSeitenPartner(d){
  if(!d||istMed(d)||!/^image\//.test(d.mime_type||""))return null;
  var art=artFuerDok(d);if(!AUSWEIS_ARTEN[art])return null;
  var t0=new Date(d.created_at).getTime();if(isNaN(t0))return null;
  var qd=seiteVonDok(d);if(qd&&qd.teil!=="vorderseite"&&qd.teil!=="rueckseite")return null;
  var mitName=!!personNameAusExt(d.extracted);
  var kand=DOCS.filter(function(x){
    if(x.id===d.id||istMed(x)||!/^image\//.test(x.mime_type||"")||artFuerDok(x)!==art)return false;
    if(qd&&seiteVonDok(x))return false;   /* beide mit KI-Angabe, aber die KI sieht kein Paar */
    var qx=seiteVonDok(x);if(qx&&qx.teil!=="vorderseite"&&qx.teil!=="rueckseite")return false;
    if(!(Math.abs(new Date(x.created_at).getTime()-t0)<=30*60000))return false;
    if(!!personNameAusExt(x.extracted)===mitName)return false;
    var vorne=mitName?d:x,hinten=mitName?x:d;
    if((hinten.weitere_seiten||[]).length||(vorne.weitere_seiten||[]).length)return false;
    return !(hinten.contract_id&&vorne.contract_id&&hinten.contract_id!==vorne.contract_id);
  });
  kand.sort(function(a,b){return Math.abs(new Date(a.created_at).getTime()-t0)-Math.abs(new Date(b.created_at).getTime()-t0);});
  if(!kand[0])return null;
  return mitName?{vorne:d,seiten:[kand[0]],hinten:kand[0],ki:false}:{vorne:kand[0],seiten:[d],hinten:d,ki:false};
}
function rueckseiteHtml(d,aktion){
  var rp=rueckseitePartner(d);if(!rp)return "";
  var name=personNameAusExt(rp.vorne.extracted),ids=rp.seiten.map(function(x){return x.id;}).join(",");
  var st=rp.schreiben?tf("{0} Seiten desselben Schreibens – zusammenführen?",rp.seiten.length+1)
    :rp.vorne.id===d.id
    ?tf("Rückseite dazu (abgelegt {0})?",datumZeit(rp.hinten.created_at))
    :tf("Rückseite von {0}?",artInfo(artFuerDok(rp.vorne)).label+(name?" · "+name:""));
  return '<div class="sug info" style="margin-top:12px"><span class="si">'+ic("doc")+'</span><div class="sb2">'+
    '<div class="st">'+esc(st)+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="'+aktion+'" data-id="'+rp.vorne.id+'" data-k="'+ids+'">'+t(rp.schreiben?"Seiten zusammenführen":"Als Seite anhängen")+'</button></div></div></div>';
}
/* Hängt die Bilder der weiteren Seiten (Rückseite bzw. Folgeseiten, IDs mit Komma) als Seiten an das erste Dokument;
   deren Einträge entfallen, die Dateien bleiben. still: ohne Neuladen und Meldung (Mehrfach-Upload). */
async function rueckseiteAnhaengen(vorneId,hintenIds,ausModal,still){
  var v=dokById(vorneId);
  var hs=String(hintenIds||"").split(",").map(function(id){return DOCS.find(function(x){return x.id===id&&id!==vorneId;});}).filter(Boolean);
  if(!v||!hs.length||hs.some(function(h){return !h.storage_path;}))return false;
  var seiten=(v.weitere_seiten||[]).slice();
  hs.forEach(function(h){seiten=seiten.concat([h.storage_path]).concat(h.weitere_seiten||[]);});
  var ext=extZusammen([v].concat(hs)),qv=seiteVonDok(v);
  ext.seite={teil:"ganz",nr:null,von:1+seiten.length,kennung:(qv&&qv.kennung)||null};
  var upd={weitere_seiten:seiten,seiten:1+seiten.length,extracted:ext};
  if(!v.contract_id)hs.some(function(h){if(h.contract_id){upd.contract_id=h.contract_id;return true;}return false;});
  if(!v.person_id)hs.some(function(h){if(h.person_id){upd.person_id=h.person_id;return true;}return false;});
  /* Volltext (Suche) der Seiten in Seitenfolge mitnehmen */
  try{
    var vt=await sb.from("documents").select("id,volltext").in("id",[v.id].concat(hs.map(function(h){return h.id;})));
    if(!vt.error&&vt.data){
      var nachId={};vt.data.forEach(function(x){if(x.volltext&&String(x.volltext).trim())nachId[x.id]=String(x.volltext).trim();});
      var teile=[v].concat(hs).map(function(x){return nachId[x.id];}).filter(Boolean);
      if(teile.length>1)upd.volltext=teile.join("\n\n");
    }
  }catch(e){}
  var r=await sb.from("documents").update(upd).eq("id",v.id).select("id");
  if(r.error||!r.data||!r.data.length){toast(t("Anhängen fehlgeschlagen")+(r.error?": "+errMsg(r.error):""),true);return false;}
  var hIds=hs.map(function(h){return h.id;});
  var r2=await sb.from("documents").delete().in("id",hIds).select("id");
  if(r2.error||!r2.data||r2.data.length!==hIds.length)toast(t("Die Seite ist angehängt, der doppelte Eintrag ließ sich aber nicht entfernen.")+(r2.error?" "+errMsg(r2.error):""),true);
  delete upd.volltext;
  if(REVIEW&&(REVIEW.id===v.id||hIds.indexOf(REVIEW.id)>=0))REVIEW=Object.assign({},v,upd);
  if(IMPORT&&IMPORT.ergebnisse)IMPORT.ergebnisse=IMPORT.ergebnisse.filter(function(x){return hIds.indexOf(x.docId)<0;});
  if(still)return true;
  await ladeDaten();
  toastOk(hs.length>1||(qv&&qv.teil==="seite")?tf("{0} Seiten zusammengeführt",1+hs.length):t("Rückseite angehängt"));
  if(ausModal){closeModal(true);dokumentOeffnen(v.id);}else render();
  return true;
}
/* Mehrfach-Upload: nur was die KI selbst als zusammengehörig erkennt und was komplett in diesem Upload liegt */
async function seitenZusammenfuehren(ids){
  var n=0,erledigt={};
  for(var i=0;i<ids.length;i++){
    if(erledigt[ids[i]])continue;
    var d=dokById(ids[i]);
    var rp=d&&kiSeitenPartner(d);if(!rp)continue;
    var alle=[rp.vorne].concat(rp.seiten);
    if(alle.some(function(x){return ids.indexOf(x.id)<0||erledigt[x.id];}))continue;
    alle.forEach(function(x){erledigt[x.id]=1;});
    if(await rueckseiteAnhaengen(rp.vorne.id,rp.seiten.map(function(x){return x.id;}).join(","),false,true)){
      n+=rp.seiten.length;
      (IMPORT.ergebnisse||[]).forEach(function(e){if(e.docId===rp.vorne.id)e.text=tf("{0} Dateien zu einem Dokument",alle.length);});
      await ladeDaten();
    }
  }
  return n;
}
/* Prüfseite: Inhaber → Person. Bekannte Person wird gleich zugeordnet, eine neue mit einem Tipp angelegt. */
var PERS_AUTO={};
function reviewPersonHtml(d){
  var name=personNameAusExt(d.extracted);if(!name)return "";
  var p=d.person_id?personById(d.person_id):personZuName(name);
  if(p&&!d.person_id&&!PERS_AUTO[d.id]){
    PERS_AUTO[d.id]=1;d.person_id=p.id;
    sb.from("documents").update({person_id:p.id}).eq("id",d.id).then(function(r){if(r&&r.error){d.person_id=null;PERS_AUTO[d.id]=0;}});
  }
  if(p)return '<div class="sug good" style="margin-top:12px"><span class="si">'+ic("user")+'</span><div class="sb2"><div class="st">'+esc(p.name)+' '+sym("check")+'</div></div></div>';
  return '<div class="sug info" style="margin-top:12px"><span class="si">'+ic("user")+'</span><div class="sb2"><div class="st">'+esc(name)+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="rv-person" data-id="'+d.id+'">'+t("Als Person anlegen")+'</button></div></div></div>';
}
async function reviewPersonSetzen(id){
  var d=dokById(id);if(!d)return;
  var p=await personAnlegen(personNameAusExt(d.extracted),id);
  if(!p)return;
  render();
  var c=d.contract_id?vertragById(d.contract_id):null;
  if(c&&!c.person_id){var u=await sb.from("contracts").update({person_id:p.id}).eq("id",c.id);if(!u.error){await ladeDaten();render();}}
}
function personFuerDoks(docs,ext){
  var mit=(docs||[]).find(function(d){return d&&d.person_id&&personById(d.person_id);});
  if(mit)return mit.person_id;
  var p=personZuName(personNameAusExt(ext));return p?p.id:"";
}
/* Vertrag mit Inhaber, aber ohne Person: zuordnen bzw. anlegen */
function vertragPersonHtml(c){
  if(c.person_id&&personById(c.person_id))return "";
  var name=String(((c.details||{}).inhaber)||"").trim();if(!name)return "";
  var p=personZuName(name);
  return '<div class="sug info"><span class="si">'+ic("user")+'</span><div class="sb2"><div class="st">'+esc(p?p.name:name)+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="v-person" data-id="'+c.id+'">'+(p?t("Person zuordnen"):t("Als Person anlegen"))+'</button></div></div></div>';
}
async function vertragPersonSetzen(cid){
  var c=vertragById(cid);if(!c)return;
  var name=String(((c.details||{}).inhaber)||"").trim().slice(0,80);if(!name)return;
  var p=personZuName(name);
  if(!p){
    var r=await sb.from("persons").insert({household_id:HH.id,name:name}).select("*").single();
    if(r.error){toast(t("Anlegen fehlgeschlagen")+": "+errMsg(r.error),true);return;}
    p=r.data;
  }
  var u=await sb.from("contracts").update({person_id:p.id}).eq("id",cid).select("id");
  if(u.error||!u.data||!u.data.length){toast(t("Speichern fehlgeschlagen")+(u.error?": "+errMsg(u.error):""),true);await ladeDaten();return;}
  var ids=DOCS.filter(function(d){return d.contract_id===cid&&!d.person_id&&!istMed(d);}).map(function(d){return d.id;});
  if(ids.length){var ud=await sb.from("documents").update({person_id:p.id}).in("id",ids);if(ud.error)toast(t("Die Dokumente ließen sich der Person nicht zuordnen.")+" "+errMsg(ud.error),true);}
  await ladeDaten();render();
  toastOk(tf("„{0}“ zugeordnet",p.name));
}
var PERS_BUSY=false;
async function personAnlegen(name,docId){
  name=(name||"").trim();if(!name||PERS_BUSY)return null;
  /* Gleicher Name schon da: beim Dokument zuordnen statt doppelt anlegen */
  var p=personMitNamen(name);
  if(p&&!docId){toast(tf("„{0}“ gibt es schon.",name),true);return null;}
  PERS_BUSY=true;
  try{
    if(!p){
      var r=await sb.from("persons").insert({household_id:HH.id,name:name}).select("*").single();
      if(r.error)throw r.error;
      p=r.data;
      toastOk(tf("Person „{0}“ angelegt",name));
    }else toastOk(tf("„{0}“ zugeordnet",p.name));
    if(docId){var u=await sb.from("documents").update({person_id:p.id}).eq("id",docId);if(u.error)throw u.error;}
    await ladeDaten();
    return p;
  }catch(e){toast(t("Anlegen fehlgeschlagen")+": "+errMsg(e),true);return null;}
  finally{PERS_BUSY=false;}
}
async function personLoeschen(id){
  var p=personById(id);if(!p)return;
  var n=DOCS.filter(function(d){return d.person_id===id;}).length,nv=CONTRACTS.filter(function(c){return c.person_id===id;}).length;
  var folgen=(nv?tn(nv,"{0} Vertrag verliert die Zuordnung.","{0} Verträge verlieren die Zuordnung."):"")+(nv&&n?" ":"")+(n?tn(n,"{0} Dokument verliert die Zuordnung.","{0} Dokumente verlieren die Zuordnung."):"");
  if(!await rueckfrage({titel:tf("„{0}“ löschen?",p.name),text:folgen,ja:t("Person löschen"),gefahr:true}))return;
  try{
    var r=await sb.from("persons").delete().eq("id",id);
    if(r.error)throw r.error;
    await ladeDaten();closeModal(true);personenVerwalten();
    toastOk(t("Person gelöscht"));
  }catch(e){toast(t("Löschen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* ---- Steuerübersicht als CSV ---- */
function medCsv(){
  var meds=DOCS.filter(function(d){return istMed(d)&&d.betrag!=null;});
  if(!meds.length){toast(t("Keine Arztkosten mit Betrag erfasst."),true);return;}
  meds=meds.slice().sort(function(a,b){
    return String(a.behandlungsdatum||a.doc_date||"").localeCompare(String(b.behandlungsdatum||b.doc_date||""));
  });
  /* Beginnt ein Text mit = + - @, würde Excel ihn als Formel ausführen → mit ' entschärfen */
  function z(s){s=String(s==null?"":s);if(/^[=+\-@\t\r]/.test(s)&&!/^-?\d+(,\d+)?$/.test(s))s="'"+s;
    return /[";\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}
  function geld(n){return Number(n).toFixed(2).replace(".",",");}
  var reihen=[[t("Jahr"),t("Datum"),t("Patient"),t("Arzt / Praxis"),t("Fachrichtung"),t("Art"),t("Betrag (EUR)")]];
  meds.forEach(function(d){
    var dt=d.behandlungsdatum||d.doc_date||"";
    reihen.push([String(dt).slice(0,4),fmtDate(dt),personName(d.person_id)||"—",
      d.arzt||"",fachInfo(d.fachrichtung||"sonstiges").label,medTypInfo(d.med_typ).label,geld(d.betrag)]);
  });
  /* Summen je Jahr und Person */
  var agg={};
  meds.forEach(function(d){
    var j=String(d.behandlungsdatum||d.doc_date||"").slice(0,4),k=j+"|"+(d.person_id||"");
    if(!agg[k])agg[k]={j:j,p:d.person_id,sum:0,n:0};
    agg[k].sum+=Number(d.betrag);agg[k].n++;
  });
  reihen.push([]);reihen.push([t("Summen je Jahr und Person")]);
  reihen.push([t("Jahr"),t("Patient"),t("Anzahl"),t("Summe (EUR)")]);
  Object.keys(agg).sort().forEach(function(k){
    var a=agg[k];reihen.push([a.j,personName(a.p)||"—",a.n,geld(a.sum)]);
  });
  var csv="﻿"+reihen.map(function(r){return r.map(z).join(";");}).join("\r\n");
  lade(new Blob([csv],{type:"text/csv;charset=utf-8"}),"arztkosten-steuer.csv");
  toastOk(t("Steuerübersicht erstellt"));
}

/* ================= Intelligente Funktionen =================
   Acht Schalter je Person (PREFS.smart) für „Zu erledigen“, „Haushalt vervollständigen“ und den Spar-Tipp.
   Ein Eintrag erscheint nur, wenn er auch etwas zu sagen hat. */
var SMART_GRUPPEN=[
  {k:"fristen",    label:"Kündigungsfristen",         text:"Fristen und fehlende Kündigungsbestätigungen."},
  {k:"preis",      label:"Preiserhöhungen",           text:"Sonderkündigungsrecht, auch aus AllTrack, und neue Beträge laut Dokument."},
  {k:"termine",    label:"Pflichttermine",            text:"HU/TÜV, Ausweise, Wartung."},
  {k:"doppelt",    label:"Doppelt versichert",        text:"Zwei Verträge derselben Art."},
  {k:"dokumente",  label:"Offene Dokumente",          text:"Ohne Vertrag oder noch nicht ausgelesen."},
  {k:"nebenkosten",label:"Nebenkosten",               text:"Auffälligkeiten, Fristen, offene Nachzahlung."},
  {k:"luecken",    label:"Haushalt vervollständigen", text:"Leere Arten, fehlende Unterlagen, Laufzeiten und Beträge."}
];
function smartAn(k){
  var s=PREFS.smart;
  if(!s||typeof s!=="object")return true;        /* nichts gespeichert = alles an */
  return s[k]!==false;
}
async function smartSchalten(k,an){
  var s=Object.assign({},PREFS.smart||{});
  s[k]=!!an;PREFS.smart=s;
  render();
  try{var r=await sb.from("user_settings").upsert({user_id:me.id,lang:curLang,smart:s,updated_at:new Date().toISOString()});if(r&&r.error)throw r.error;}
  catch(e){toast(t("Einstellung konnte nicht gespeichert werden.")+" "+errMsg(e),true);}
}
/* Weggeklickte Vorschläge und Hinweise: je Person in der Datenbank (auf allen Geräten gleich), lokal gespiegelt.
   "ah_weg" ist der alte, nur gerätelokale Speicher – wird beim Laden übernommen. */
var WEG=null;
function wegLokalKey(){return "ah_weg:"+(me&&me.id?me.id:"");}
function weggeklickt(){
  if(WEG)return WEG;
  var l=Array.isArray(PREFS&&PREFS.ausgeblendet)?PREFS.ausgeblendet.slice():[],da={};
  [wegLokalKey(),"ah_weg"].forEach(function(k){try{var x=JSON.parse(localStorage.getItem(k)||"[]");if(Array.isArray(x))l=l.concat(x);}catch(e){}});
  WEG=l.filter(function(k){if(typeof k!=="string"||!k||da[k])return false;da[k]=1;return true;});
  return WEG;
}
function istWeg(key){return weggeklickt().indexOf(key)>=0;}
async function wegSpeichern(liste,still){
  WEG=liste.slice(-800);PREFS=PREFS||{};PREFS.ausgeblendet=WEG;
  try{localStorage.setItem(wegLokalKey(),JSON.stringify(WEG));localStorage.removeItem("ah_weg");}catch(e){}
  if(!still)render();
  if(!me)return;
  try{var r=await sb.from("user_settings").upsert({user_id:me.id,lang:curLang,ausgeblendet:WEG,updated_at:new Date().toISOString()});if(r&&r.error)throw r.error;}
  catch(e){if(!still)toast(t("Nur auf diesem Gerät ausgeblendet.")+" "+errMsg(e),true);}
}
function wegklicken(key){
  var s=weggeklickt().slice();if(s.indexOf(key)<0)s.push(key);
  toastRueck(t("Ausgeblendet"),function(){return einblenden(function(k){return k===key;});});
  return wegSpeichern(s);
}
function einblenden(passt){return wegSpeichern(weggeklickt().filter(function(k){return !passt(k);}));}
/* Nach dem Laden der Einstellungen: lokal Weggeklicktes (auch von früher) in die Datenbank übernehmen */
function wegAbgleichen(){
  var db=Array.isArray(PREFS&&PREFS.ausgeblendet)?PREFS.ausgeblendet:[];WEG=null;
  if(weggeklickt().length>db.length)wegSpeichern(weggeklickt(),true);
}

/* ---------------- Preiserhöhung: Daten aus dem Schreiben ---------------- */
/* Ab wann gilt der neue Preis (butler-extract v26: gueltigAb)? Nur ein plausibles Datum nach dem Schreiben */
function preisAb(d){
  var ab=d&&d.extracted&&d.extracted.gueltigAb,dt=d&&(d.doc_date||tsTag(d.created_at));
  return (typeof ab==="string"&&/^\d{4}-\d\d-\d\d$/.test(ab)&&(!dt||ab>=dt))?ab:null;
}
/* Bis wann gilt das Sonderkündigungsrecht (1.36.0: je Art)? Nennt das Schreiben selbst eine Frist (butler-extract v29:
   sonderkuendigungBis), gilt sie. Sonst Strom/Gas bis zum Tag vor dem neuen Preis (§ 41 Abs. 5 EnWG), Internet/Mobilfunk
   drei Monate ab dem Schreiben (§ 57 Abs. 1 TKG), Kranken bis zum Ende des Monats, in dem der neue Beitrag gilt (§ 175
   Abs. 4 SGB V), höchstens zwei Monate (§ 205 Abs. 4 VVG). Alles andere und ohne bekanntes Datum: rund einen Monat nach
   dem Schreiben, längstens bis zum Tag vor dem neuen Preis – frühestens das Schreiben selbst. */
function preisArt(d){
  var c=d.contract_id?vertragById(d.contract_id):null,k=c?c.art:(d.extracted&&d.extracted.art);
  return typeof k==="string"&&ARTEN[k]?k:null;
}
function preisFrist(d){
  var dt=d&&(d.doc_date||tsTag(d.created_at));if(!istIsoDatum(dt))return null;dt=String(dt).slice(0,10);
  var brief=isoOderNull(d.extracted&&d.extracted.sonderkuendigungBis);
  if(brief&&brief>=dt&&brief<=plusTage(dt,400))return brief;
  var ab=preisAb(d),k=preisArt(d),vorher=ab?(plusTage(ab,-1)<dt?dt:plusTage(ab,-1)):null;
  if((k==="strom"||k==="gas")&&vorher)return vorher;
  if(k==="internet"||k==="mobilfunk")return addMonthsISO(dt,3);
  if(k==="kranken"&&ab){
    var p=ab.split("-").map(Number),mEnde=isoAusUTC(new Date(Date.UTC(p[0],p[1],0))),zwei=addMonthsISO(dt,2);
    return mEnde<zwei?mEnde:zwei;
  }
  var bis=plusTage(dt,28);
  return vorher&&vorher<bis?vorher:bis;
}

/* ---------------- Neuer Betrag laut Dokument (1.41.0) ----------------
   Nennt das neueste Dokument mit Konditionen (Police, Vertrag, Preisänderung, bei Versicherungen auch die Beitragsrechnung) einen
   anderen Betrag als der Vertrag, wurde er beim Hochladen nicht übernommen. {c, d, k, iv, ab, key} oder null. Kein Hinweis, wenn
   - ein gleich altes oder neueres Dokument den Betrag im Vertrag bestätigt (Warm- und Kaltmiete, Angebot und Rechnung),
   - der Betrag im Vertrag laut Preisverlauf erst nach dem Dokument galt,
   - der neue Betrag noch nicht gilt (dann ab diesem Tag),
   - jemand „Nicht übernehmen“ gewählt hat (der Haken an der Aufgabe räumt nur die Aufgabe weg, nicht diesen Hinweis). */
function betragGiltAb(d){
  var dt=isoOderNull(docDatum(d)),ab=isoOderNull(d.extracted&&d.extracted.gueltigAb);
  return ab&&(!dt||(ab>=plusTage(dt,-366)&&ab<=plusTage(dt,731)))?ab:dt;   /* rückwirkend höchstens ein Jahr, sonst Lesefehler */
}
function betragHinweis(c){
  var art=c.art||"sonstiges",ph=vertragPhase(c),heute=todayISO();
  if(c.kosten==null||(ph!=="laufend"&&ph!=="kommend")||!grundfeld(art,"kosten")||spiegelArt(art))return null;
  var vers=artInfo(art).g==="vers",beginn=isoOderNull(c.vertragsstart),pl=preisListe(c),zuletzt=pl.length?pl[pl.length-1].bis:"";
  var l=DOCS.filter(function(d){
    var x=d.extracted;
    return d.contract_id===c.id&&x&&!istMed(d)&&!x.istMedizin&&numOrNull(x.kosten)>0&&INTERVALL[x.kostenIntervall]&&anbieterPasst(c,x);
  }).map(function(d){
    var x=d.extracted,dt=isoOderNull(docDatum(d))||"";
    return {c:c,d:d,k:numOrNull(x.kosten),iv:x.kostenIntervall,dt:dt,ab:betragGiltAb(d),anders:preisAnders(c,x.kosten,x.kostenIntervall),
      gilt:/^(police|vertrag|preisaenderung)$/.test(d.doc_type)||(vers&&d.doc_type==="rechnung"),key:"betragdok:"+d.id};
  });
  var x=l.filter(function(y){return y.gilt&&(!y.ab||y.ab<=heute||(beginn&&y.ab<=beginn));})
    .sort(function(a,b){return a.dt===b.dt?0:(a.dt<b.dt?1:-1);})[0];
  if(!x||!x.anders||(x.ab>x.dt?x.ab:x.dt)<=zuletzt||istErledigt(x.key))return null;
  if(l.some(function(y){return !y.anders&&y.dt>=x.dt;}))return null;
  var nk=numOrNull((c.details||{}).nebenkosten);
  if(istMiete(art)&&nk>0&&Math.abs(preisMonat(x.k,x.iv)-preisMonat(c.kosten,c.kosten_intervall)-nk)<0.01)return null;   /* Warmmiete */
  return x;
}
function betragFest(b,iv){return betragJe(b,iv).replace(/ /g,"\u00a0");}   /* ohne Umbruch vor „/ Jahr“ */
function betragHinweisTitel(x){
  return tf(artProfil(x.c.art||"sonstiges").kl==="Beitrag (€)"?"Neuer Beitrag: {0}":"Neuer Betrag: {0}",betragFest(x.k,x.iv));
}
function betragHinweisQuelle(x){return tf("laut {0} vom {1}",dtInfo(x.d.doc_type).label,fmtDate(docDatum(x.d)));}
function betragHinweisKarte(c){
  var x=betragHinweis(c);if(!x)return "";
  var p=preisProzent(preisMonat(c.kosten,c.kosten_intervall),preisMonat(x.k,x.iv));
  return '<div class="sug '+(p>0?"warn":"info")+'"><span class="si">'+ic("euro")+'</span><div class="sb2">'+
    '<div class="st">'+esc(betragHinweisTitel(x))+preisProzentHtml(p)+'</div>'+
    '<div class="sx">'+esc(betragHinweisQuelle(x)+" · "+tf("bisher {0}",betragFest(c.kosten,c.kosten_intervall)))+'</div>'+
    '<div class="sa"><button class="btn sm" data-a="bh-ja" data-id="'+esc(c.id)+'" data-k="'+esc(x.d.id)+'">'+ic("check",16)+' '+t("Übernehmen")+'</button>'+
      '<button class="btn ghost sm" data-a="d-open" data-id="'+esc(x.d.id)+'">'+t("Ansehen")+'</button>'+
      '<button class="btn ghost sm" data-a="bh-nein" data-id="'+esc(c.id)+'" data-k="'+esc(x.d.id)+'">'+t("Nicht übernehmen")+'</button></div></div></div>';
}
async function betragSpeichern(id,upd){
  var r=await sb.from("contracts").update(upd).eq("id",id).select("id");
  geschrieben(r,t("Es wurde nichts geändert – fehlende Berechtigung?"));
  await ladeDaten();render();
}
/* did: das Dokument, dessen Betrag auf dem Knopf stand – hat sich inzwischen etwas geändert, nichts Falsches übernehmen */
async function betragUebernehmen(id,did){
  var c=vertragById(id),x=c&&betragHinweis(c);if(!x||x.d.id!==did){render();return;}
  var alt={kosten:c.kosten,kosten_intervall:c.kosten_intervall,details:c.details||null};
  var det=preisMerken(c,c.details,x.k,x.iv,x.ab||todayISO());
  try{
    await betragSpeichern(id,{kosten:x.k,kosten_intervall:x.iv,details:Object.keys(det).length?det:null});
    toastRueck(t("Übernommen"),async function(){
      try{await betragSpeichern(id,alt);toast(t("Rückgängig gemacht"));}catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
    },true);
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
async function betragNicht(id,did){
  var c=vertragById(id),x=c&&betragHinweis(c);if(!x||x.d.id!==did||!HH){render();return;}
  await erledigtEintragen(x.key,"nicht_noetig",terminTitel(c,artInfo(c.art||"sonstiges"))+" · "+betragHinweisTitel(x),async function(){
    toastRueck(t("Bisheriger Betrag bleibt"),function(){return erledigtZurueck(x.key);});
  });
}

/* Laufende Sonderkündigungsfristen aus Schreiben. at: dasselbe Ereignis steht schon aus AllTrack da */
function preisBriefe(){
  var heute=todayISO();
  return DOCS.filter(function(d){return d.doc_type==="preisaenderung";}).map(function(d){
    var c=d.contract_id?vertragById(d.contract_id):null,sp=c?spiegelArt(c.art||""):null,k=sp?atKommend(sp):null;
    return {d:d,c:c,sp:sp,at:!!(k&&k.erhoehung),bis:preisFrist(d),ab:preisAb(d),vom:String(d.doc_date||tsTag(d.created_at)).slice(0,10)};
  }).filter(function(x){return !!x.bis&&x.bis>=heute&&!(x.c&&imArchiv(x.c));});
}
function preisBriefTitel(x){return x.c?terminTitel(x.c,artInfo(x.c.art||"sonstiges")):t("Preiserhöhung");}
function preisBriefText(x){
  return (x.c?t("Preiserhöhung")+" · ":"")+(x.ab?tf("neuer Preis ab {0}",fmtDate(x.ab)):tf("Schreiben vom {0}",fmtDate(x.vom)))+" · "+tf("Sonderkündigung bis {0}",fmtDate(x.bis));
}

/* ================= Zu erledigen (1.26.0) =================
   Entscheidungen vom 06.12.2026: nur Frist/Geld und offene Dokumente, jedes Ereignis (ev) nur einmal.
   Erledigt gilt für den ganzen Haushalt (butler.erledigt, mit Name), Später nur für mich (user_settings.spaeter).
   Fristen kommen spätestens 7 Tage vorher zurück; danach gibt es kein Später mehr.
   Lücken sammelt die Karte „Haushalt vervollständigen“, Spar-Tipps stehen unter Haushaltskosten und am Vertrag. */
var ERLEDIGT=[],ERLEDIGT_STAND=0;   /* zählt lokale Änderungen – ältere Ladeantworten werden verworfen */
function erledigtZeile(key){for(var i=0;i<ERLEDIGT.length;i++)if(ERLEDIGT[i].schluessel===key)return ERLEDIGT[i];return null;}
function istErledigt(keys){return (Array.isArray(keys)?keys:[keys]).some(function(k){return !!erledigtZeile(k);});}
/* Erinnerungen: die Einwendungsfrist hängt am zusammengefassten Nebenkosten-Eintrag */
function erinnerungErledigt(key){
  var m=/^nkeinwand:(.+)$/.exec(key||"");
  return istErledigt(key)||(!!m&&istErledigt("nkab:"+m[1]));
}
function spaeterBis(key){
  var s=PREFS&&PREFS.spaeter,d=(s&&typeof s==="object")?s[key]:null;
  return (typeof d==="string"&&istIsoDatum(d)&&d>todayISO())?d:null;
}
async function ladeErledigt(hh){
  var stand=++ERLEDIGT_STAND;
  try{
    var r=await sb.from("erledigt").select("*").eq("household_id",hh).order("erledigt_am",{ascending:false}).limit(1000);
    if(!r||r.error||!HH||HH.id!==hh||stand!==ERLEDIGT_STAND)return;
    ERLEDIGT=r.data||[];
    if(["start","erledigen","vorschlaege"].indexOf(route().name)>=0)render();
  }catch(e){}
}

function aufgaben(){
  var v=[],heute=todayISO();
  if(smartAn("fristen")){
    /* Kündigungsfrist in den nächsten 60 Tagen */
    CONTRACTS.forEach(function(c){
      if(c.status!=="aktiv")return;
      var f=fristInfo(c);if(f.days==null||f.days>60||!f.lastDay)return;
      var a=artInfo(c.art||"sonstiges");
      v.push({key:"frist:"+c.id+":"+f.lastDay,ev:"c:"+c.id+":kuendigen",datum:f.lastDay,
        titel:terminTitel(c,a),text:(artFehltImNamen(c,a)?a.label+" · ":"")+t("Letzter Kündigungstag")+" · "+fmtDate(f.lastDay)+angenommenZusatz(f.angenommen),href:"#/vertrag?id="+c.id});
    });
    /* AllTrack (1.32.0): letzter Kündigungstag bzw. Tarifende von Strom, Gas, Wasser in den nächsten 60 Tagen */
    atBereiche().forEach(function(b){
      var k=b.k,sp=b.sp,y=atFrist(sp);if(!y||daysUntil(y.datum)>60)return;
      var a=artInfo(k);
      v.push({key:"at"+y.art+":"+sp+":"+y.datum,ev:"at:"+sp+":kuendigen",datum:y.datum,
        titel:a.label+(y.anbieter?" · "+y.anbieter:""),text:atFristText(y),href:"#/art?k="+k});
    });
    /* Neuer Vertrag steht fest, der alte läuft ungekündigt weiter – dasselbe Ereignis wie seine Frist */
    CONTRACTS.forEach(function(c){
      if(vertragPhase(c)!=="laufend")return;
      var n=nachfolgerVon(c);if(!n)return;
      var a=artInfo(c.art||"sonstiges"),ab=istIsoDatum(n.vertragsstart)?String(n.vertragsstart).slice(0,10):null;
      v.push({key:"abloesen:"+c.id+":"+n.id,ev:"c:"+c.id+":kuendigen",datum:ab&&ab>=heute?ab:null,level:"amber",
        titel:terminTitel(c,a),text:tf("{0} beginnt am {1} – alten Vertrag kündigen?",n.anbieter||a.label,fmtDate(n.vertragsstart)),href:"#/vertrag?id="+c.id});
    });
    /* Kündigung ohne Bestätigung: 14 Tage nach „Als gekündigt markieren“, bis 90 Tage nach dem Vertragsende */
    CONTRACTS.forEach(function(c){
      if(c.status!=="gekuendigt")return;
      if(istIsoDatum(c.gekuendigt_zum)&&daysUntil(c.gekuendigt_zum)<-90)return;
      if(istIsoDatum(c.gekuendigt_am)&&daysUntil(c.gekuendigt_am)>-14)return;
      if(DOCS.some(function(d){return d.contract_id===c.id&&d.doc_type==="kuendigung";}))return;
      var a=artInfo(c.art||"sonstiges");
      v.push({key:"kbest:"+c.id,ev:"c:"+c.id+":kbest",level:"amber",
        titel:terminTitel(c,a),text:t("Kündigungsbestätigung fehlt")+(istIsoDatum(c.gekuendigt_am)?" · "+tf("gekündigt am {0}",fmtDate(c.gekuendigt_am)):""),
        href:"#/vertrag?id="+c.id});
    });
  }
  if(smartAn("preis")){
    /* AllTrack zuerst: dort steht die Frist aus dem Brief. Nur Erhöhung mit Sonderkündigung. */
    atBereiche().forEach(function(b){
      var k=b.k,sp=b.sp,x=atKommend(sp);if(!x||!x.erhoehung||!istIsoDatum(x.frist)||x.frist<heute||daysUntil(x.frist)>60)return;
      var a=artInfo(k);
      v.push({key:"at:"+sp+":"+x.ab,ev:"at:"+sp,datum:x.frist,
        titel:a.label+(x.anbieter?" · "+x.anbieter:""),text:tf("Preiserhöhung ab {0} · Sonderkündigung bis {1}",fmtDate(x.ab),fmtDate(x.frist)),href:"#/art?k="+k});
    });
    preisBriefe().forEach(function(x){
      v.push({key:"preis:"+x.d.id,ev:x.sp?"at:"+x.sp:(x.c?"c:"+x.c.id+":preis":"d:"+x.d.id+":preis"),datum:x.bis,titel:preisBriefTitel(x),text:preisBriefText(x),
        href:x.c?"#/vertrag?id="+x.c.id:null,aktion:x.c?null:"d-open",id:x.c?null:x.d.id});
    });
    CONTRACTS.forEach(function(c){
      var x=betragHinweis(c);if(!x)return;
      v.push({key:"betrag:"+x.d.id,ev:"c:"+c.id+":preis",level:"amber",titel:terminTitel(c,artInfo(c.art||"sonstiges")),
        text:betragHinweisTitel(x)+" · "+betragHinweisQuelle(x),href:"#/vertrag?id="+c.id});
    });
  }
  /* Pflichttermine (HU/TÜV, Ausweise, Wartung) */
  if(smartAn("termine"))CONTRACTS.forEach(function(c){
    var a=artInfo(c.art||"sonstiges");
    if(imArchiv(c)||!a.termin)return;
    var td=terminDatum(c,a);
    if(!td&&a.key==="fuehrerschein"){v.push({key:"fsdatum:"+c.id,ev:"c:"+c.id+":termin",level:"amber",
      titel:terminTitel(c,a),text:(artFehltImNamen(c,a)?a.label+" · ":"")+t("Ausstellungsdatum fehlt"),href:"#/vertrag?id="+c.id});return;}
    if(!istIsoDatum(td))return;
    var dt=String(td).slice(0,10),st=ausweisStufe(a.key,dt);if(st===null?daysUntil(dt)>60:!st)return;
    v.push({key:(st===1?"termin6:":"termin:")+c.id+":"+td,ev:"c:"+c.id+":termin",datum:dt,
      titel:terminTitel(c,a),text:(artFehltImNamen(c,a)?a.label+" · ":"")+terminWas(c,a)+" · "+fmtDate(dt),href:"#/vertrag?id="+c.id});
  });
  /* Doppelt bezahlt */
  if(smartAn("doppelt"))Object.keys(ARTEN).forEach(function(k){
    if(!ARTEN[k].einzig)return;
    var l=vertraegeDerArt(k).filter(function(c){return vertragPhase(c)==="laufend";});if(l.length<2)return;
    var a=artInfo(k);
    v.push({key:"doppelt:"+k+":"+l.length,ev:"art:"+k+":doppelt",level:"red",
      titel:tf("Zwei Verträge für {0}",a.label),text:l.map(function(c){return c.anbieter||"?";}).join(" · "),href:"#/art?k="+k});
  });
  /* Offene Dokumente */
  if(smartAn("dokumente")){
    var frei=dokumenteOhneVertrag().filter(function(d){return !kiFehlt(d);});
    if(frei.length){
      var zv=zuordnungsVorschlaege(frei).length;
      v.push({key:"frei:"+frei.length,ev:"dok:frei",level:"gray",
        titel:tn(frei.length,"{0} Dokument ohne Vertrag","{0} Dokumente ohne Vertrag"),
        text:zv?tn(zv,"Ein Vorschlag zum Zuordnen liegt bereit.","{0} Vorschläge zum Zuordnen liegen bereit."):t("Einem Vertrag zuordnen"),
        href:"#/dokumente?f=ohne&von=start"});
    }
    var ohneKi=dokumenteOhneKi();
    if(ohneKi.length)v.push({key:"kipend:"+ohneKi.length,ev:"dok:ki",level:"amber",
      titel:tn(ohneKi.length,"{0} Dokument wartet auf die KI","{0} Dokumente warten auf die KI"),
      text:t("Jetzt auslesen und dem passenden Vertrag zuordnen?"),href:"#/dokumente?von=start"});
  }
  if(smartAn("nebenkosten"))v=v.concat(nkAufgaben());

  /* Ein Ereignis nur einmal: der erste Eintrag vertritt es – auch wenn er erledigt oder verschoben ist */
  var gesehen={},raus=[];
  v.forEach(function(x,i){
    if(x.ev){if(gesehen[x.ev])return;gesehen[x.ev]=1;}
    x.keys=[x.key].concat(x.keys||[]);
    x.erledigt=istErledigt(x.keys);
    x.weg=!!x.weg||x.keys.some(istWeg);          /* früher weggeklickt (je Person) */
    x.days=x.datum?daysUntil(x.datum):null;
    if(!x.level)x.level=x.days!=null?ampel(x.days):"gray";
    /* Später geht nur bis 7 Tage vor der Frist */
    x.spMax=x.datum?plusTage(x.datum,-7):null;
    x.bis=spaeterBis(x.key);
    if(x.bis&&x.spMax&&x.bis>x.spMax)x.bis=x.spMax>heute?x.spMax:null;
    x.nr=i;
    raus.push(x);
  });
  function rang(x){return x.days!=null?x.days:(x.level==="red"?15:(x.level==="amber"?45:90));}
  return raus.sort(function(a,b){return rang(a)-rang(b)||a.nr-b.nr;});
}
function aufgabenOffen(){return aufgaben().filter(function(x){return !x.erledigt&&!x.weg&&!x.bis;});}
function aufgabeVon(key){return aufgaben().find(function(x){return x.key===key;})||null;}
function aufgStufe(x){return x.level==="red"?"red":(x.level==="amber"?"amber":"gray");}
/* Trennpunkt nie am Zeilenanfang */
function escPunkt(s){return esc(s).replace(/ · /g,"&nbsp;· ");}
function aufgZeile(x){
  var lv=aufgStufe(x),rechts=x.days!=null?tageTxt(x.days):(x.betrag?eur(x.betrag):"");
  var inhalt='<span class="aufx"><span class="auft">'+escPunkt(x.titel)+'</span>'+(x.text?'<span class="aufs">'+escPunkt(x.text)+'</span>':"")+'</span>'+
    (rechts?'<span class="aufw '+lv+'">'+esc(rechts)+'</span>':"");
  var koerper=x.href?'<a class="aufb" href="'+esc(x.href)+'">'+inhalt+'</a>'
    :'<button class="aufb" type="button" data-a="'+esc(x.aktion||"noop")+'"'+(x.id?' data-id="'+esc(x.id)+'"':"")+'>'+inhalt+'</button>';
  return '<div class="aufg"><button class="aufk '+lv+'" type="button" data-a="aufg" data-k="'+esc(x.key)+'" aria-label="'+esc(tf("Erledigt oder später: {0}",x.titel))+'">'+
    '<span class="aufkr"></span></button>'+koerper+'</div>';
}
/* Kreis antippen: Erledigt (für alle) oder Später (nur für mich) */
function aufgBlatt(key){
  var x=aufgabeVon(key);if(!x)return;
  var heute=todayISO(),morgen=plusTage(heute,1),woche=plusTage(heute,7),max=x.spMax,opt=[];
  if(!max||max>=morgen){
    opt.push([morgen,t("Morgen")]);
    if(!max||max>=woche)opt.push([woche,t("In einer Woche")]);
    else if(max>morgen)opt.push([max,tf("Bis {0}",fmtDate(max))]);
  }
  openModal('<h2 class="mhead aufmh">'+esc(x.titel)+'</h2>'+
    (x.text?'<p class="hint aufmt">'+escPunkt(x.text)+'</p>':"")+
    '<div class="auflbl">'+t("Für alle im Haushalt")+'</div>'+
    '<button class="btn full" type="button" data-a="erl-ok" data-k="'+esc(key)+'">'+ic("check")+' '+t("Erledigt")+'</button>'+
    (opt.length?'<div class="auflbl">'+t("Später – nur für dich")+'</div><div class="aufsp">'+opt.map(function(o){
      return '<button class="btn line" type="button" data-a="sp-ok" data-k="'+esc(key)+'" data-d="'+esc(o[0])+'">'+esc(o[1])+'</button>';
    }).join("")+'</div>':"")+
    blattZu());
}
async function erledigtSetzen(key){
  var x=aufgabeVon(key);if(!x||!HH)return;
  closeModal(true);
  await erledigtEintragen(key,"erledigt",x.titel,function(){
    toastRueck(t("Erledigt"),function(){return erledigtZurueck(key);},true);
  });
}
/* Sofort zeigen, dann speichern; scheitert das, verschwindet der Eintrag wieder */
async function erledigtEintragen(key,art,titel,danach){
  var hh=HH.id;titel=String(titel||"").slice(0,300);
  var neu={id:"lokal:"+key,household_id:hh,schluessel:key,art:art,titel:titel,user_id:me?me.id:null,user_name:null,erledigt_am:new Date().toISOString()};
  ERLEDIGT_STAND++;ERLEDIGT=[neu].concat(ERLEDIGT);render();
  try{
    var r=await sb.from("erledigt").upsert({household_id:hh,schluessel:key,art:art,titel:titel},{onConflict:"household_id,schluessel",ignoreDuplicates:true});
    if(r&&r.error)throw r.error;
    await danach();
    ladeErledigt(hh);
  }catch(e){
    ERLEDIGT=ERLEDIGT.filter(function(z){return z!==neu;});render();
    toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);
  }
}
/* Später: je Person, abgelaufene Einträge fliegen beim Speichern raus */
async function spaeterSetzen(key,bis,rueck){
  if(!me)return;
  var heute=todayISO(),vorher=PREFS.spaeter,s={};
  var alt=(vorher&&typeof vorher==="object"&&!Array.isArray(vorher))?vorher:{};
  var altBis=(typeof alt[key]==="string"&&istIsoDatum(alt[key])&&alt[key]>heute)?alt[key]:null;
  Object.keys(alt).filter(function(k){return typeof alt[k]==="string"&&istIsoDatum(alt[k])&&alt[k]>heute;})
    .sort(function(a,b){return alt[a]<alt[b]?1:-1;}).slice(0,300).forEach(function(k){s[k]=alt[k];});
  if(bis&&istIsoDatum(bis)&&bis>heute)s[key]=bis;else delete s[key];
  closeModal(true);
  PREFS.spaeter=s;render();
  try{
    var r=await sb.from("user_settings").upsert({user_id:me.id,lang:curLang,spaeter:s,updated_at:new Date().toISOString()});
    if(r&&r.error)throw r.error;
    var msg=bis?tf("Kommt am {0} wieder",fmtDate(bis)):t("Wieder offen");
    if(rueck)toast(msg);else toastRueck(msg,function(){return spaeterSetzen(key,altBis,true);});
  }catch(e){PREFS.spaeter=vorher;render();toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Wieder öffnen: die Zeile löschen; „Brauche ich nicht“ bei einer leeren Art hakt sie wieder an */
async function erledigtZurueck(key){
  var z=erledigtZeile(key);if(!z||!HH)return;
  var hh=HH.id,vorher=ERLEDIGT;
  ERLEDIGT_STAND++;ERLEDIGT=ERLEDIGT.filter(function(x){return x.schluessel!==key;});render();
  try{
    var r=await sb.from("erledigt").delete().eq("household_id",hh).eq("schluessel",key);
    if(r&&r.error)throw r.error;
    var m=/^art:([a-z0-9_]+):leer$/.exec(key);
    if(m&&ARTEN[m[1]]&&!artAktiv(m[1])){await speichereSetup(aktiveArten().concat([m[1]]),true);render();}
    toast(t("Wieder offen"));
  }catch(e){ERLEDIGT=vorher;render();toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}

/* ---------------- Haushalt vervollständigen ----------------
   Lücken als eine Karte mit Fortschritt; je Lücke „Brauche ich nicht“ für den ganzen Haushalt.
   Bei 100 % verschwindet die Karte. */
var LUECKEN_AUF=false;
function fehlendeDoks(c){
  var da={},vers=artInfo(c.art||"sonstiges").g==="vers";
  DOCS.forEach(function(d){if(d.contract_id!==c.id)return;da[d.doc_type]=1;
    if(vers&&dokBeitrag(d))da.rechnung=1;});   /* Versicherer schicken die erste Beitragsrechnung meist im Versicherungsschein mit (1.40.2) */
  return Object.keys(sollDoks(c)).filter(function(k){
    if(da[k])return false;
    if(k==="police"&&da.vertrag)return false;   /* Versicherung: ein Vertragsdokument genügt statt der Police */
    return true;
  });
}
function luecken(){
  var v=[],ok=0;
  /* Laufzeit fehlt – ohne sie gibt es keine Fristwarnung (Energie aus AllTrack: Laufzeit und Unterlagen liegen dort) */
  CONTRACTS.forEach(function(c){
    if(c.status!=="aktiv"||vertragPhase(c)!=="laufend"||!hatFristen(c.art)||spiegelArt(c.art||""))return;
    if(fristInfo(c).kind!=="unbekannt"||istErledigt("fristen:"+c.id)||istWeg("fristlos:"+c.id)){ok++;return;}
    var a=artInfo(c.art||"sonstiges"),ohneStart=!istIsoDatum(c.vertragsstart),ohneMl=numOrNull(c.mindestlaufzeit_monate)==null;
    v.push({key:"fristen:"+c.id,icon:a.icon,titel:terminTitel(c,a),
      text:ohneStart&&ohneMl?t("Vertragsbeginn und Mindestlaufzeit fehlen"):(ohneStart?t("Vertragsbeginn fehlt"):(ohneMl?t("Mindestlaufzeit fehlt"):t("Laufzeit prüfen"))),
      aktion:"v-laufzeit",id:c.id});
  });
  /* Betrag fehlt – sonst ist die Summe unter Haushaltskosten unbemerkt zu niedrig */
  CONTRACTS.forEach(function(c){
    if(!brauchtBetrag(c))return;
    if(c.kosten!=null||istErledigt("betrag:"+c.id)){ok++;return;}
    v.push(betragLuecke(c));
  });
  /* Angehakte Art ohne Vertrag */
  aktiveArten().forEach(function(k){
    if(!ARTEN[k])return;
    if(spiegelArt(k)||vertraegeDerArt(k).length||istErledigt("art:"+k+":leer")||(ARTEN[k].spiegel&&energieFehlt())){ok++;return;}
    var a=artInfo(k);
    v.push({key:"art:"+k+":leer",icon:a.icon,titel:a.label,text:t("noch nichts hinterlegt"),href:"#/neu?art="+k});
  });
  /* Unterlagen fehlen */
  CONTRACTS.forEach(function(c){
    if(c.status!=="aktiv"||imArchiv(c)||spiegelArt(c.art||""))return;
    var soll=sollDoks(c);if(!Object.keys(soll).length)return;
    var fehlt=fehlendeDoks(c);
    if(!fehlt.length||istErledigt("unterlagen:"+c.id)){ok++;return;}
    var a=artInfo(c.art||"sonstiges");
    v.push({key:"unterlagen:"+c.id,icon:a.icon,titel:terminTitel(c,a),
      text:tf("Fehlt: {0}",fehlt.map(function(k){return t(soll[k]);}).join(", ")),href:"#/vertrag?id="+c.id});
  });
  /* Übliches, das nicht angehakt ist */
  standardArten().forEach(function(k){
    if(artAktiv(k))return;
    if(istErledigt("art:"+k)||istErledigt("art:"+k+":leer")){ok++;return;}
    var a=artInfo(k);
    v.push({key:"art:"+k,icon:a.icon,titel:a.label,text:t("Fast jeder Haushalt hat das"),href:"#/einrichten"});
  });
  var n=ok+v.length,p=n?Math.floor(ok/n*100):100;
  if(v.length&&p>99)p=99;
  return {liste:v,prozent:p};
}
function lueckeZeile(x){
  var inhalt='<span class="vi">'+sym(x.icon)+'</span><span class="aufx"><span class="auft">'+escPunkt(x.titel)+'</span><span class="aufs">'+escPunkt(x.text)+'</span></span>';
  var koerper=x.href?'<a class="vbody" href="'+esc(x.href)+'">'+inhalt+'</a>'
    :'<button class="vbody" type="button" data-a="'+esc(x.aktion)+'" data-id="'+esc(x.id)+'">'+inhalt+'</button>';
  return '<div class="vrow">'+koerper+'<button class="vno" type="button" data-a="nicht-noetig" data-k="'+esc(x.key)+'">'+t("Brauche ich nicht")+'</button></div>';
}
function lueckenKarte(){
  if(!smartAn("luecken"))return "";
  var l=luecken();if(!l.liste.length)return "";
  var zeige=LUECKEN_AUF?l.liste:l.liste.slice(0,3);
  return '<div class="sect">'+t("Haushalt vervollständigen")+'<span class="more">'+l.prozent+' %</span></div>'+
    '<section class="card vcard"><div class="vbar" role="img" aria-label="'+l.prozent+' %"><i style="width:'+l.prozent+'%"></i></div>'+
    zeige.map(lueckeZeile).join("")+
    (l.liste.length>3?'<button class="lnk vmehr" type="button" data-a="luecken-auf" aria-expanded="'+LUECKEN_AUF+'">'+
      (LUECKEN_AUF?t("Weniger anzeigen"):tf("Alle {0} anzeigen",l.liste.length))+'</button>':"")+
  '</section>';
}
async function nichtNoetig(key){
  var g=luecken().liste.find(function(x){return x.key===key;});if(!g||!HH)return;
  await erledigtEintragen(key,"nicht_noetig",g.titel,async function(){
    var m=/^art:([a-z0-9_]+):leer$/.exec(key);
    if(m&&artAktiv(m[1])){await speichereSetup(aktiveArten().filter(function(k){return k!==m[1];}),true);render();}
    toastRueck(t("Für den Haushalt ausgeblendet"),function(){return erledigtZurueck(key);});
  });
}

/* ---------------- Verwaltung: eine Zeile, nur für den Superadmin ---------------- */
function adminZeile(){
  var reg=regWartend(),zt=ztHinweise();
  if(!reg.length&&!zt.length)return "";
  var teile=(reg.length?[tn(reg.length,"{0} Registrierung wartet auf Freigabe","{0} Registrierungen warten auf Freigabe")]:[]).concat(zt);
  return '<a class="adminz" href="#/zentrale?tab='+(reg.length?"konten":"ki")+'">'+ic("user",18)+'<span>'+esc(teile.join(" · "))+'</span>'+ic("right",16)+'</a>';
}

/* ---------------- Seite „Zu erledigen“ (ersetzt „Vorschläge“) ---------------- */
function viewErledigen(){
  var alle=aufgaben(),heute=todayISO();
  var offen=alle.filter(function(x){return !x.erledigt&&!x.weg&&!x.bis;});
  var spaeter=alle.filter(function(x){return !x.erledigt&&!x.weg&&x.bis;});
  var grenze=plusTage(heute,-30);
  /* neueste zuerst, Tag in Ortszeit (die Datenbank liefert UTC) */
  var verlauf=ERLEDIGT.filter(function(z){return tsTag(z.erledigt_am)>=grenze;})
    .sort(function(a,b){return (Date.parse(b.erledigt_am)||0)-(Date.parse(a.erledigt_am)||0);}).slice(0,60);
  return zurueck("#/start",t("Start"))+seitenTitel(t("Zu erledigen"))+teilFehltHtml()+
    '<section class="card aufliste">'+(offen.length?offen.map(aufgZeile).join("")
      :'<div class="aufleer">'+ic("check",18)+'<span>'+t("Nichts zu tun")+'</span></div>')+'</section>'+
    (spaeter.length?'<div class="sect">'+t("Später")+'</div><section class="card aufliste">'+spaeter.map(function(x){
      return '<div class="aufg"><span class="aufi">'+ic("clock",18)+'</span>'+
        '<span class="aufx aufb"><span class="auft">'+escPunkt(x.titel)+'</span><span class="aufs">'+esc(tf("Bis {0}",fmtDate(x.bis)))+'</span></span>'+
        '<button class="btn sm line" type="button" data-a="sp-weg" data-k="'+esc(x.key)+'">'+t("Wieder zeigen")+'</button></div>';
    }).join("")+'</section>':"")+
    (verlauf.length?'<div class="sect">'+t("Zuletzt erledigt")+'</div><section class="card aufliste">'+verlauf.map(function(z){
      var wer=(me&&z.user_id===me.id)?t("Du"):(z.user_name||t("Jemand"));
      var sub=(z.art==="nicht_noetig"?t(/^betragdok:/.test(z.schluessel)?"Nicht übernommen":"Brauche ich nicht")+" · ":"")+wer+" · "+fmtDate(tsTag(z.erledigt_am));
      return '<div class="aufg"><span class="aufi ok">'+ic("check",18)+'</span>'+
        '<span class="aufx aufb"><span class="auft">'+escPunkt(z.titel||t("Eintrag"))+'</span><span class="aufs">'+escPunkt(sub)+'</span></span>'+
        '<button class="btn sm line" type="button" data-a="erl-weg" data-k="'+esc(z.schluessel)+'">'+t("Wieder öffnen")+'</button></div>';
    }).join("")+'</section>':"")+
    '<div class="sect">'+t("Welche Hinweise willst du sehen?")+'</div>'+
    '<section class="card"><div class="pickliste">'+SMART_GRUPPEN.map(function(g){
      var an=smartAn(g.k);
      return '<button class="artpick'+(an?" on":"")+'" type="button" data-a="smart" data-k="'+g.k+'" data-v="'+(an?"0":"1")+'">'+
        '<span class="pn">'+t(g.label)+'<br><span class="mut" style="font-size:var(--fs2);font-weight:var(--fw-meta)">'+t(g.text)+'</span></span>'+
        '<span class="ck">'+ic("check",14)+'</span></button>';
    }).join("")+'</div></section>';
}

/* ================= Häuser & Mitglieder =================
   Mehrere Häuser (Adressen) je Konto, Mitglieder mit Rollen.
   Grundsatz: Solange ein Haus Mitglieder hat, hat es einen Admin – das
   erzwingt die Datenbank (Trigger admin_pflicht); hier wird es nur freundlich
   erklärt, bevor jemand dagegenläuft. Haushalte teilt All-Home mit AllTrack. */
var ROLLEN=[];     /* public.household_members meiner Häuser: household_id, user_id, is_admin */
var MITGL={};      /* hid → Liste aus household_members_info (mit E-Mail) */
var hhBusy=false;

async function ladeRollen(){
  try{
    var r=await sbPub.from("household_members").select("household_id,user_id,is_admin");
    ROLLEN=(r&&!r.error&&r.data)?r.data:[];
  }catch(e){ROLLEN=[];}
}
function ichAdmin(hid){
  return !!me&&ROLLEN.some(function(r){return r.household_id===hid&&r.user_id===me.id&&r.is_admin;});
}
function mitgliederZahl(hid){return ROLLEN.filter(function(r){return r.household_id===hid;}).length;}
function adminZahl(hid){return ROLLEN.filter(function(r){return r.household_id===hid&&r.is_admin;}).length;}
/* Hausliste neu laden. Ändert sich dabei das aktive Haus (z. B. weil es
   gelöscht wurde), werden dessen Daten nachgeladen – sonst stünden die alten da. */
async function haeuserNeuLaden(){
  var vorher=HH?HH.id:null;
  await ladeHaushalte();await ladeRollen();
  if((HH?HH.id:null)!==vorher){
    LADEFEHLER=null;setupWahl=null;
    try{await ladeSetup();await ladeDaten();await ladeEnergie();}
    catch(e){LADEFEHLER=errMsg(e);}
  }
}
function hausById(id){return HOUSEHOLDS.find(function(h){return h.id===id;})||null;}

async function ladeMitglieder(hid){
  var r=await sbPub.rpc("household_members_info",{p_household_id:hid});
  if(r&&r.error)throw r.error;
  MITGL[hid]=(r&&r.data)||[];
  return MITGL[hid];
}
/* Fehlercodes der Datenbank in verständliche Sätze übersetzen */
function hausFehler(e){
  var m=errMsg(e);
  if(/last_admin/.test(m))return t("Es muss immer mindestens einen Admin geben. Ernenne zuerst jemand anderen zum Admin.");
  if(/last_household/.test(m))return t("Das ist dein einziger Haushalt. Lege zuerst einen weiteren an.");
  if(/not_admin/.test(m))return t("Dafür brauchst du Admin-Rechte in diesem Haus.");
  if(/cannot_remove_self/.test(m))return t("Dich selbst nimmst du über „Haus verlassen“ heraus.");
  if(/invalid_or_expired/.test(m))return t("Der Code ist ungültig oder abgelaufen.");
  if(/not.a.member/.test(m))return t("Du bist kein Mitglied dieses Hauses.");
  return m;
}

/* ---- Liste aller Häuser ---- */
function viewHaushalte(){
  var zeilen=HOUSEHOLDS.map(function(h){
    var n=mitgliederZahl(h.id),aktiv=HH&&h.id===HH.id;
    return '<a class="slot" href="#/haushalt?id='+encodeURIComponent(h.id)+'">'+
      '<span class="ai">'+ic("house")+'</span>'+
      '<span class="sb3"><span class="sn">'+esc(h.name||t("Haushalt"))+'</span>'+
      '<span class="ss">'+(h.adresse?esc(h.adresse):t("Keine Adresse"))+'</span>'+
      '<span class="ss">'+tn(n,"{0} Mitglied","{0} Mitglieder")+(ichAdmin(h.id)?' · '+t("Admin"):"")+'</span></span>'+
      '<span class="srt">'+(aktiv?'<span class="pill on">'+t("aktiv")+'</span>':"")+'<span class="go">'+ic("right",18)+'</span></span>'+
    '</a>';
  }).join("");
  return zurueck("#/mehr",t("Mehr"))+seitenTitel(t("Häuser & Mitglieder"))+
    '<div class="slots">'+zeilen+'</div>'+
    '<div class="factions">'+
      '<button class="btn" data-a="hh-neu">'+ic("plus")+' '+t("Neues Haus anlegen")+'</button>'+
      '<button class="btn ghost" data-a="hh-join">'+ic("link")+' '+t("Mit Einladungscode beitreten")+'</button>'+
    '</div>'+
    /* 1.28.0: „Verschieben“ gehört hierher (vorher eigene Zeile in Mehr) */
    (HOUSEHOLDS.length>1?'<section class="card hhum">'+mehrZeile("#/umzug","swap",t("In anderen Haushalt verschieben"),esc(t("Verträge, Dokumente, Nebenkosten")))+'</section>':"");
}

/* ---- Ein Haus: Adresse, Mitglieder, Einladen, Verlassen/Löschen ---- */
function viewHaushalt(id){
  var h=hausById(id);
  if(!h)return zurueck("#/haushalte",t("Häuser & Mitglieder"))+seitenTitel(t("Nicht gefunden"));
  var admin=ichAdmin(h.id),aktiv=HH&&h.id===HH.id,liste=MITGL[h.id];
  if(!liste)ladeMitglieder(h.id).then(render).catch(function(e){MITGL[h.id]=[];toast(hausFehler(e),true);render();});
  var allein=mitgliederZahl(h.id)<=1,einzigesHaus=HOUSEHOLDS.length<=1;
  var mitglieder=!liste?'<div class="spin" style="margin:18px auto"></div>':
    liste.map(function(m){
      var ich=me&&m.user_id===me.id;
      var inhalt='<span class="di av">'+esc(((m.email||"?")[0]||"?").toUpperCase())+'</span>'+
        '<span class="db"><span class="dn">'+(m.email?esc(m.email):'<span class="mut">'+t("unbekanntes Konto")+'</span>')+'</span>'+
        '<span class="dm">'+(ich?'<span class="pill">'+t("Du")+'</span>':"")+
          (m.is_admin?'<span class="pill admin">'+ic("shield",12)+' '+t("Admin")+'</span>':'<span>'+t("Mitglied")+'</span>')+'</span></span>';
      /* Admins verwalten andere; jeder darf seine eigene Admin-Rolle abgeben */
      return (admin?'<button class="drow3" data-a="mg-menu" data-id="'+esc(h.id)+'" data-uid="'+esc(m.user_id)+'">'+inhalt+'<span class="go">'+ic("more",18)+'</span></button>'
                   :'<div class="drow3">'+inhalt+'</div>');
    }).join("");
  return zurueck("#/haushalte",t("Häuser & Mitglieder"))+
    '<div class="hhkopf"><span class="hhi">'+ic("house",26)+'</span><div style="min-width:0">'+
      '<h1 class="hhn">'+esc(h.name||t("Haushalt"))+'</h1>'+
      '<div class="hha">'+ic("pin",15)+' '+(h.adresse?esc(h.adresse):t("Keine Adresse"))+'</div></div></div>'+
    '<div class="factions" style="margin-top:0">'+
      (aktiv?'':'<button class="btn" data-a="hh-pick" data-id="'+esc(h.id)+'">'+ic("swap")+' '+t("Zu diesem Haus wechseln")+'</button>')+
      (admin?'<button class="btn ghost" data-a="hh-edit" data-id="'+esc(h.id)+'">'+ic("pencil")+' '+t("Name & Adresse bearbeiten")+'</button>':"")+
    '</div>'+
    '<div class="sect">'+t("Mitglieder")+(liste?'<span class="more">'+liste.length+'</span>':"")+'</div>'+
    '<section class="card"><div class="dlist">'+mitglieder+'</div>'+
      (admin?'<div class="factions" style="margin-top:14px"><button class="btn ghost" data-a="hh-invite" data-id="'+esc(h.id)+'">'+ic("users")+' '+t("Person einladen")+'</button></div>'
            :'<p class="hint" style="margin:12px 4px 0">'+t("Mitglieder verwalten können nur Admins.")+'</p>')+
    '</section>'+
    (einzigesHaus?'':'<div class="factions">'+
      (allein?'':'<button class="btn ghost" data-a="hh-leave" data-id="'+esc(h.id)+'">'+ic("logout")+' '+t("Haus verlassen")+'</button>')+
      (admin?'<button class="btn danger" data-a="hh-del" data-id="'+esc(h.id)+'">'+ic("trash")+' '+t("Haus löschen")+'</button>':"")+
    '</div>');
}

/* ---- Umschalter (Tipp auf den Hausnamen oben) ---- */
function haushaltWaehlen(){
  openModal('<h2 class="mhead">'+t("Haus wählen")+'</h2>'+
    '<div class="mlist">'+HOUSEHOLDS.map(function(h){
      return '<button class="setupcat'+(HH&&h.id===HH.id?" on":"")+'" data-a="hh-pick" data-id="'+esc(h.id)+'">'+
        ic("house")+'<span style="min-width:0;flex:1"><span class="hhw">'+esc(h.name||t("Haushalt"))+'</span>'+
        (h.adresse?'<span class="hhwa">'+esc(h.adresse)+'</span>':"")+'</span>'+
        '<span class="ck">'+ic("check",18)+'</span></button>';
    }).join("")+'</div>'+
    '<div class="factions">'+
      '<a class="btn ghost" href="#/haushalte">'+ic("users")+' '+t("Häuser & Mitglieder verwalten")+'</a>'+
    '</div>');
}
async function haushaltSetzen(id){
  if(!id||(HH&&id===HH.id)){closeModal();return;}
  var neu=hausById(id);if(!neu)return;
  HH=neu;
  try{localStorage.setItem(hhKey(),id);}catch(e){}
  closeModal(true);
  if(!dhPause(2))tor(ladeHtml());
  LADEFEHLER=null;
  try{await ladeSetup();await ladeDaten();await ladeEnergie();}
  catch(e){LADEFEHLER=errMsg(e);}
  setupWahl=null;
  toast(tf("Jetzt in „{0}“",HH.name||t("Haushalt")));
  render();
}

/* ---- Anlegen / Bearbeiten ---- */
function hausFormular(id){
  var h=id?hausById(id):null;
  openModal('<h2 class="mhead">'+(h?t("Haus bearbeiten"):t("Neues Haus"))+'</h2>'+
    '<form data-form="haus"'+(h?' data-id="'+esc(h.id)+'"':"")+'>'+
      fld(t("Name"),'<input class="inp" id="h_name" maxlength="60" required value="'+esc(h?h.name||"":"")+'" placeholder="'+esc(t("z. B. Wohnung Frankfurt"))+'">')+
      fld(t("Adresse"),'<input class="inp" id="h_adresse" maxlength="200" autocomplete="street-address" value="'+esc(h?h.adresse||"":"")+'" placeholder="'+esc(t("Straße Nr., PLZ Ort"))+'">')+
      '<div class="factions">'+
        '<button class="btn" type="submit">'+ic("check")+' '+(h?t("Speichern"):t("Haus anlegen"))+'</button>'+
        '<button class="btn ghost" type="button" data-a="modal-close">'+t("Abbrechen")+'</button>'+
      '</div>'+
    '</form>');
  var f=$("#h_name");if(f)f.focus();
}
async function hausSpeichern(id){
  if(hhBusy)return;
  var name=val("h_name"),adresse=val("h_adresse");
  if(!name){toast(t("Bitte einen Namen eingeben."),true);return;}
  hhBusy=true;
  try{
    if(id){
      var r=await sbPub.from("households").update({name:name,adresse:adresse||null}).eq("id",id).select("id");
      geschrieben(r,"not_admin");
      closeModal(true);await haeuserNeuLaden();render();
      toastOk(t("Gespeichert"));
    }else{
      var c=await sbPub.rpc("create_household",{p_name:name,p_adresse:adresse||null});
      if(c.error)throw c.error;
      await haeuserNeuLaden();
      closeModal(true);
      toastOk(tf("„{0}“ angelegt",name));
      await haushaltSetzen(c.data);
      go("#/einrichten");
    }
  }catch(e){toast(hausFehler(e),true);}
  finally{hhBusy=false;}
}

/* ---- Beitreten per Code ---- */
function beitretenFormular(){
  openModal('<h2 class="mhead">'+t("Mit Code beitreten")+'</h2>'+
    '<form data-form="beitreten">'+
      fld(t("Einladungscode"),'<input class="inp code-in" id="h_code" maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD1234">')+
      '<div class="factions">'+
        '<button class="btn" type="submit">'+ic("check")+' '+t("Beitreten")+'</button>'+
        '<button class="btn ghost" type="button" data-a="modal-close">'+t("Abbrechen")+'</button>'+
      '</div>'+
    '</form>');
  var f=$("#h_code");if(f)f.focus();
}
async function beitreten(){
  if(hhBusy)return;
  var code=val("h_code").replace(/\s+/g,"").toUpperCase();
  if(code.length<6){toast(t("Bitte den Code aus der Einladung eingeben."),true);return;}
  hhBusy=true;
  try{
    var r=await sbPub.rpc("redeem_invite",{p_code:code});
    if(r.error)throw r.error;
    await haeuserNeuLaden();
    closeModal(true);
    await haushaltSetzen(r.data);
  }catch(e){toast(hausFehler(e),true);}
  finally{hhBusy=false;}
}

/* ---- Einladen ---- */
async function einladen(hid){
  var h=hausById(hid);if(!h)return;
  try{
    var r=await sbPub.rpc("create_invite",{p_household_id:hid});
    if(r.error)throw r.error;
    var code=String(r.data||"");
    var text=tf("Komm in unseren Haushalt „{0}“ bei All-Home. Code: {1} (14 Tage gültig) – {2}",h.name||"",code,location.origin+location.pathname);
    openModal('<h2 class="mhead">'+t("Person einladen")+'</h2>'+
      '<p class="hint" style="margin:0 0 12px">'+t("Die Person meldet sich mit eigenem Konto an und gibt unter Mehr › Häuser & Mitglieder diesen Code ein. Er gilt 14 Tage und nur einmal.")+'</p>'+
      '<div class="code" id="h_einl">'+esc(code)+'</div>'+
      '<div class="factions">'+
        (teilenMoeglich()?'<button class="btn" data-a="hh-share" data-text="'+esc(text)+'">'+ic("share")+' '+t("Einladung teilen")+'</button>':"")+
        '<button class="btn ghost" data-a="hh-copy" data-text="'+esc(code)+'">'+ic("copy")+' '+t("Code kopieren")+'</button>'+
        '<button class="btn ghost" data-a="modal-close">'+t("Fertig")+'</button>'+
      '</div>');
  }catch(e){toast(hausFehler(e),true);}
}
async function kopieren(text){
  try{await navigator.clipboard.writeText(text);toastOk(t("Kopiert"));}
  catch(e){toast(t("Kopieren ging nicht – bitte den Code abschreiben."),true);}
}
async function teilen(text){
  var A=appP("AllHome");
  if(istApp()&&A&&A.textTeilen){try{await A.textTeilen({text:text,titel:t("Teilen")});}catch(e){kopieren(text);}return;}
  if(!navigator.share){kopieren(text);return;}
  try{await navigator.share({title:"All-Home",text:text});}
  catch(e){if(e&&e.name!=="AbortError")kopieren(text);}
}

/* ---- Mitglied: Rolle ändern, entfernen ---- */
function mitgliedMenue(hid,uid){
  var m=(MITGL[hid]||[]).find(function(x){return x.user_id===uid;});if(!m)return;
  var ich=me&&uid===me.id,letzterAdmin=m.is_admin&&adminZahl(hid)<=1;
  openModal('<h2 class="mhead">'+esc(m.email||"–")+'</h2>'+
    '<p class="hint" style="margin:0 0 12px">'+(m.is_admin?t("Admin"):t("Mitglied"))+(ich?' · '+t("Du"):"")+'</p>'+
    (letzterAdmin?'<div class="sug info" style="margin-bottom:12px"><span class="si">'+ic("shield")+'</span><div class="sb2"><div class="sx">'+
      t("Einziger Admin – bleibt es, bis jemand anderes Admin ist.")+'</div></div></div>':"")+
    '<div class="factions" style="margin-top:0">'+
      (m.is_admin?(letzterAdmin?"":'<button class="btn ghost" data-a="mg-admin" data-id="'+esc(hid)+'" data-uid="'+esc(uid)+'" data-v="0">'+ic("shield")+' '+(ich?t("Meine Admin-Rechte abgeben"):t("Admin-Rechte entziehen"))+'</button>')
                 :'<button class="btn" data-a="mg-admin" data-id="'+esc(hid)+'" data-uid="'+esc(uid)+'" data-v="1">'+ic("shield")+' '+t("Zum Admin machen")+'</button>')+
      (ich||letzterAdmin?"":'<button class="btn danger" data-a="mg-remove" data-id="'+esc(hid)+'" data-uid="'+esc(uid)+'">'+ic("trash")+' '+t("Aus dem Haus entfernen")+'</button>')+
      '<button class="btn ghost" data-a="modal-close">'+t("Schließen")+'</button>'+
    '</div>');
}
async function mitgliedAdmin(hid,uid,wert){
  if(hhBusy)return;hhBusy=true;
  try{
    var r=await sbPub.rpc("set_member_admin",{p_household_id:hid,p_user_id:uid,p_is_admin:!!wert});
    if(r.error)throw r.error;
    closeModal(true);await ladeRollen();await ladeMitglieder(hid);render();
    toast(wert?t("Ist jetzt Admin"):t("Admin-Rechte entzogen"));
  }catch(e){toast(hausFehler(e),true);}
  finally{hhBusy=false;}
}
async function mitgliedEntfernen(hid,uid){
  var m=(MITGL[hid]||[]).find(function(x){return x.user_id===uid;});
  if(!await rueckfrage({titel:tf("{0} aus dem Haus entfernen?",m?m.email:""),text:t("Die Person sieht danach nichts mehr davon."),ja:t("Entfernen"),gefahr:true}))return;
  if(hhBusy)return;hhBusy=true;
  try{
    var r=await sbPub.rpc("remove_household_member",{p_household_id:hid,p_user_id:uid});
    if(r.error)throw r.error;
    closeModal(true);await ladeRollen();await ladeMitglieder(hid);render();
    toast(t("Entfernt"));
  }catch(e){toast(hausFehler(e),true);}
  finally{hhBusy=false;}
}

/* ---- Verlassen ---- */
async function hausVerlassen(hid){
  var h=hausById(hid);if(!h)return;
  /* vorab erklären statt in die Sperre laufen */
  if(ichAdmin(hid)&&adminZahl(hid)<=1&&mitgliederZahl(hid)>1){toast(hausFehler("last_admin"),true);return;}
  /* Letztes Mitglied (1.34.0): Verlassen löscht das Haus samt allem (leave_household) – also wie „Haus löschen“
     deutlich warnen, Namen eintippen lassen und vorher die Dateien beider Apps entfernen */
  if(mitgliederZahl(hid)<=1){
    if(HOUSEHOLDS.length<=1){toast(hausFehler("last_household"),true);return;}
    loeschenFormular(hid,true);return;
  }
  if(!await rueckfrage({titel:tf("„{0}“ verlassen?",h.name||""),text:t("Du siehst danach nichts mehr aus diesem Haus."),ja:t("Haus verlassen"),gefahr:true}))return;
  if(hhBusy)return;hhBusy=true;
  try{
    /* Frisch nachsehen: Sind die anderen inzwischen gegangen, wäre das hier das Löschen – dann der Weg oben */
    var alle=await sbPub.from("household_members").select("user_id").eq("household_id",hid);
    if(alle.error)throw alle.error;
    if(!(alle.data||[]).some(function(m){return m.user_id!==me.id;})){loeschenFormular(hid,true);return;}
    var r=await sbPub.rpc("leave_household",{p_household_id:hid});
    if(r.error)throw r.error;
    delete MITGL[hid];
    await haeuserNeuLaden();
    toast(t("Du hast das Haus verlassen."));
    go("#/haushalte");
  }catch(e){toast(hausFehler(e),true);}
  finally{hhBusy=false;}
}

/* ---- Löschen: erst Dateien (All-Home und AllTrack), dann die Daten ---- */
/* verlassen = letztes Mitglied verlässt das Haus: gleicher Ablauf, am Ende leave_household statt delete_household */
function loeschenFormular(hid,verlassen){
  var h=hausById(hid);if(!h)return;
  var n=mitgliederZahl(hid);
  openModal('<h2 class="mhead">'+(verlassen?t("Haus verlassen"):t("Haus löschen"))+'</h2>'+
    '<div class="sug bad" style="margin-bottom:14px"><span class="si">'+ic("alert")+'</span><div class="sb2">'+
      '<div class="st">'+t("Endgültig – nicht rückgängig zu machen")+'</div>'+
      '<div class="sx">'+(verlassen?t("Du bist das letzte Mitglied. Mit dem Verlassen werden Verträge, Dokumente, Gesundheit und die AllTrack-Zählerstände dieses Hauses gelöscht.")
                       :n>1?tf("Löscht für alle {0} Mitglieder: Verträge, Dokumente, Gesundheit und die AllTrack-Zählerstände dieses Hauses.",n)
                           :t("Löscht Verträge, Dokumente, Gesundheit und die AllTrack-Zählerstände dieses Hauses."))+'</div>'+
    '</div></div>'+
    '<form data-form="haus-loeschen" data-id="'+esc(hid)+'"'+(verlassen?' data-verlassen="1"':"")+'>'+
      fld(tf("Zum Bestätigen „{0}“ eintippen",h.name||""),'<input class="inp" id="h_bestaetigen" autocomplete="off" spellcheck="false">')+
      '<div class="factions">'+
        '<button class="btn danger" type="submit">'+ic("trash")+' '+(verlassen?t("Verlassen und löschen"):t("Endgültig löschen"))+'</button>'+
        '<button class="btn ghost" type="button" data-a="modal-close">'+t("Abbrechen")+'</button>'+
      '</div>'+
    '</form>');
}
async function dateienEntfernen(client,bucket,tabelle,hid,mitSeiten){
  var r=await client.from(tabelle).select(mitSeiten?"storage_path,weitere_seiten":"storage_path").eq("household_id",hid);
  if(r.error)throw r.error;
  var pfade=[].concat.apply([],(r.data||[]).map(dokPfade));
  await dateienLoeschen(client,bucket,pfade);
  return pfade.length;
}
async function dateienLoeschen(client,bucket,pfade){
  for(var i=0;i<pfade.length;i+=100){
    var x=await client.storage.from(bucket).remove(pfade.slice(i,i+100));
    if(x&&x.error)throw x.error;
  }
}
async function hausLoeschen(hid,verlassen){
  var h=hausById(hid);if(!h)return;
  if(val("h_bestaetigen").trim()!==(h.name||"").trim()){
    toast(t("Der Name stimmt nicht überein."),true);var f=$("#h_bestaetigen");if(f){f.focus();f.classList.add("bad");}return;
  }
  if(hhBusy)return;hhBusy=true;
  var knopf=document.querySelector('[data-form="haus-loeschen"] button[type=submit]'),knopfText=knopf?knopf.innerHTML:"";
  if(knopf){knopf.disabled=true;knopf.textContent=t("Wird gelöscht …");}
  try{
    /* Frisch nachsehen (anderes Gerät kann inzwischen etwas geändert haben): Admin? Nicht das letzte Haus? */
    var pm=await sbPub.from("household_members").select("household_id,is_admin").eq("user_id",me.id);
    if(pm.error)throw pm.error;
    var eigene=pm.data||[];
    if(eigene.length<=1)throw new Error("last_household");
    if(verlassen){
      /* Nur wenn wirklich niemand sonst mehr drin ist – sonst würde hier fremdes Material gelöscht */
      var alle=await sbPub.from("household_members").select("user_id").eq("household_id",hid);
      if(alle.error)throw alle.error;
      if((alle.data||[]).some(function(m){return m.user_id!==me.id;}))throw hinweisFehler(t("Inzwischen gibt es weitere Mitglieder – bitte die Seite neu laden."));
    }else if(!eigene.some(function(m){return m.household_id===hid&&m.is_admin;}))throw new Error("not_admin");
    await dateienEntfernen(sb,BUCKET,"documents",hid,true);     /* All-Home (mit weiteren Seiten) */
    await dateienEntfernen(sbPub,"documents","documents",hid);  /* AllTrack */
    /* Letztes Mitglied: leave_household löscht Haus und Daten (_haushalt_daten_loeschen), auch ohne Admin-Rolle */
    var r=await sbPub.rpc(verlassen?"leave_household":"delete_household",{p_household_id:hid});
    if(r.error)throw r.error;
    delete MITGL[hid];
    closeModal(true);
    await haeuserNeuLaden();
    toast(verlassen?tf("„{0}“ verlassen und gelöscht",h.name||""):tf("„{0}“ gelöscht",h.name||""));
    go("#/haushalte");
  }catch(e){
    toast(t("Löschen fehlgeschlagen")+": "+hausFehler(e),true);
    if(knopf){knopf.disabled=false;knopf.innerHTML=knopfText;}
  }
  finally{hhBusy=false;}
}

/* ================= Fahrzeuge =================
   Bei KFZ-Versicherung, Fahrzeug, Leasing und KFZ-Steuer soll man auf einen
   Blick sehen, um welches Auto es geht: Kennzeichen als Schild, dazu Marke und
   Modell. Werte aus dem Fahrzeugschein (FIN, HSN/TSN) stehen in den Details. */
function istFahrzeugArt(k){return artFelder(k).some(function(f){return f.k==="kennzeichen";});}
/* Kennzeichen vereinheitlichen: Großbuchstaben, einfache Leerzeichen */
function kzNorm(s){return String(s||"").toUpperCase().replace(/\s+/g," ").replace(/\s*-\s*/g,"-").trim();}
function fahrzeugVon(c){
  if(!c||!istFahrzeugArt(c.art))return null;
  var d=c.details||{};
  var kz=kzNorm(d.kennzeichen),name=[d.marke,d.modell].filter(function(x){return x&&String(x).trim();}).join(" ");
  if(!kz&&!name)return null;
  return {kz:kz,name:name};
}
/* Kennzeichen als kleines Schild (EU-Streifen links) */
function kzHtml(kz,gross){
  if(!kz)return "";
  return '<span class="kz'+(gross?" gross":"")+'" title="'+esc(t("Kennzeichen"))+'"><span>'+esc(kz)+'</span></span>';
}
/* Eine Zeile „[FB-SK 1990] VW Golf" für Listen */
function fahrzeugZeile(c,gross){
  var f=fahrzeugVon(c);if(!f)return "";
  return '<span class="fzg">'+kzHtml(f.kz,gross)+(f.name?'<span class="fzn">'+esc(f.name)+'</span>':"")+'</span>';
}

/* KI-Schlüssel → Felder des Katalogs. Nur Felder, die die Art kennt, werden übernommen. */
var KI_DETAIL_KARTE={
  versichertesObjekt:"versichert",deckungsart:"deckungsart",deckungssumme:"deckungssumme",
  selbstbeteiligung:"selbstbeteiligung",schadenfreiheitsklasse:"sf_klasse",sfProzent:"sf_prozent",
  kennzeichen:"kennzeichen",marke:"marke",modell:"modell",fin:"fin",hsn:"hsn",tsn:"tsn",
  erstzulassung:"erstzulassung",huBis:"hu_bis",
  rufnummer:"rufnummer",datenvolumen:"datenvolumen",endgeraet:"endgeraet",
  geschwindigkeit:"geschwindigkeit",router:"router",
  zaehlernummer:"zaehlernummer",malo:"malo",maloId:"malo",marktlokation:"malo",jahresverbrauch:"jahresverbrauch",arbeitspreis:"arbeitspreis",grundpreis:"grundpreis",
  aboStufe:"tarif_stufe",profile:"profile",zinssatz:"zinssatz",iban:"iban",
  objekt:"objekt",flaeche:"flaeche",nebenkosten:"nebenkosten",
  leistungsumfang:"leistungsumfang",mitgliedsnummer:"mitgliedsnummer"
};
function detailsAusExtrakt(ext,art){
  var roh=(ext&&ext.details)||{},erlaubt={},aus={};
  artFelder(art).forEach(function(f){erlaubt[f.k]=f;});
  Object.keys(roh).forEach(function(k){
    var feld=KI_DETAIL_KARTE[k]||k,v=roh[k];
    if(!erlaubt[feld]||v==null||v==="")return;
    var typ=erlaubt[feld].t;
    if(typ==="eur"||typ==="num"){v=numOrNull(v);if(v==null)return;}
    else if(typ==="date"){v=String(v).slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return;}
    else v=String(v).trim();
    if(feld==="kennzeichen")v=kzNorm(v);
    if(feld==="fin"||feld==="hsn"||feld==="tsn")v=String(v).toUpperCase().replace(/\s+/g,"");
    if(feld==="malo"){v=maloNorm(v);if(!v)return;}
    aus[feld]=v;
  });
  /* Ältere Auslesungen nennen manches nur in den Stichpunkten („Zählernummer: 6DME…“, „Arbeitspreis: 14,14 → 14,28 ct/kWh“) */
  Object.keys(erlaubt).forEach(function(k){
    if(aus[k]!=null)return;
    var v=detailAusStichpunkten(ext,k,erlaubt[k].t);if(v==null)return;
    if(k==="kennzeichen")v=kzNorm(v);
    if(k==="fin"||k==="hsn"||k==="tsn")v=String(v).toUpperCase().replace(/\s+/g,"");
    if(k==="malo"){v=maloNorm(v);if(!v)return;}
    aus[k]=v;
  });
  /* Ausweise: Inhaber ist die Person, für die das Dokument ausgestellt ist */
  if(erlaubt.inhaber&&!aus.inhaber&&ext&&ext.vertragspartner)aus.inhaber=String(ext.vertragspartner).trim().slice(0,80);
  return aus;
}
/* Stichpunkt „Bezeichnung: Wert“ → Feldwert. Bei „alt → neu“ gilt der neue Wert. Nur exakte Bezeichnungen (oder feste Synonyme). */
var FELD_SYNONYME={zaehlernummer:["Zähler-Nr","Zählernr","Zähler-Nummer"],
  malo:["MaLo","MaLo-Id","MaLo-Nr","Marktlokation","Marktlokations-ID","Marktlokations-Id","Marktlokationsnummer","Marktlokations-Identifikationsnummer","ID der Marktlokation"],rufnummer:["Telefonnummer","Mobilfunknummer"],
  kennzeichen:["Amtliches Kennzeichen"],fin:["FIN","Fahrgestellnummer","Fahrzeug-Identifizierungsnummer"],mitgliedsnummer:["Mitglieds-Nr"],
  deckungssumme:["Versicherungssumme"],tarif_stufe:["Tarif"]};
function detailAusStichpunkten(ext,k,typ){
  var liste=Array.isArray(ext&&ext.wichtig)?ext.wichtig:[];
  if(!liste.length||!FELDER[k]||typ==="date")return null;
  var namen=[FELDER[k].l].concat(FELD_SYNONYME[k]||[]).map(function(n){return artText(String(n).replace(/\s*\([^)]*\)\s*$/,"")).trim();});
  for(var i=0;i<liste.length;i++){
    var s=String(liste[i]||""),p=s.indexOf(":");if(p<1)continue;
    if(namen.indexOf(artText(s.slice(0,p)).trim())<0)continue;
    var w=s.slice(p+1);if(w.indexOf("→")>=0)w=w.slice(w.lastIndexOf("→")+1);
    w=w.replace(/\s*\([^)]*\)\s*$/,"").trim();if(!w)continue;
    if(typ==="num"||typ==="eur"){
      var m=w.match(/-?\d[\d.]*(?:,\d+)?/),n=m?numOrNull(m[0]):null;if(n==null)continue;
      if(k==="arbeitspreis"&&/€|eur/i.test(w)&&!/ct|cent/i.test(w))n=Math.round(n*100000)/1000;   /* €/kWh → ct/kWh */
      return n;
    }
    return w.slice(0,80);
  }
  return null;
}
/* Plausibilität der Fahrzeugnummern: warnen, nie blockieren */
function fahrzeugWarnungen(det){
  var w=[];
  if(det.fin&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(det.fin))w.push(t("Die FIN hat normalerweise 17 Zeichen (ohne I, O, Q)."));
  if(det.hsn&&!/^\d{4}$/.test(det.hsn))w.push(t("Die HSN (zu 2.1) besteht aus 4 Ziffern."));
  if(det.tsn&&!/^[A-Z0-9]{3,10}$/.test(det.tsn))w.push(t("Die TSN (zu 2.2) besteht aus Buchstaben und Ziffern – für die Versicherung zählen die ersten 3."));
  return w;
}

/* ================= KI-Stufen =================
   Wie in AllTrack: Schnell · Gründlich · Maximal. Das Modell ordnet die Edge
   Function fest zu (butler-extract, -med-explain, -research), hier wird nur die
   Stufe gewählt. Gilt je Person, Standard „Gründlich“. In der App heißt sie
   „Genauigkeit“ (1.29.0); Modellnamen und Kosten zeigt nur die Verwaltung (KI-Kosten). */
var KI_STUFEN={
  basic:   {name:"Schnell",  model:"Claude Haiku 5.5",  sub:"Klare Fotos und einfache Belege"},
  advanced:{name:"Gründlich",model:"Claude Sonnet 5.5", sub:"Mehrseitige Verträge, schwierige Fotos"},
  max:     {name:"Maximal",  model:"Claude Opus 5.5",   sub:"Für knifflige Dokumente, dauert länger"}
};
function kiStufe(){
  var v=PREFS&&PREFS.ai_level;
  if(!KI_STUFEN[v]){try{v=localStorage.getItem("ah_ki");}catch(e){v=null;}}
  return KI_STUFEN[v]?v:"advanced";
}
async function setzeKiStufe(v){
  if(!KI_STUFEN[v])return;
  PREFS=PREFS||{};PREFS.ai_level=v;
  try{localStorage.setItem("ah_ki",v);}catch(e){}
  closeModal(true);render();
  if(!me)return;
  try{
    var r=await sb.from("user_settings").upsert({user_id:me.id,ai_level:v,updated_at:new Date().toISOString()});
    if(r&&r.error)throw r.error;
  }catch(e){toast(t("Genauigkeit konnte nicht dauerhaft gespeichert werden.")+" "+errMsg(e),true);}
}
/* Blatt aus „Mehr › Einstellungen › KI“: der Standard der Person, ohne Modellnamen */
function kiStufeBlatt(){
  var akt=kiStufe();
  openModal('<h2 class="mhead">'+t("Genauigkeit")+'</h2>'+
    '<div class="mlist">'+Object.keys(KI_STUFEN).map(function(k){
      var s=KI_STUFEN[k];
      return '<button class="setupcat'+(k===akt?" on":"")+'" data-a="ki-set" data-v="'+k+'">'+ic("sparkles")+
        '<span style="min-width:0;flex:1"><span class="hhw">'+esc(t(s.name))+'</span>'+
        '<span class="hhwa">'+esc(t(s.sub))+'</span></span>'+
        '<span class="ck">'+ic("check",18)+'</span></button>';
    }).join("")+'</div>'+
    blattZu());
}
/* Verwaltung › KI-Kosten: welche Stufe welches Modell nutzt */
function kiStufenLegende(){
  return tf("Genauigkeit: {0}",Object.keys(KI_STUFEN).map(function(k){return t(KI_STUFEN[k].name)+" = "+KI_STUFEN[k].model.replace("Claude ","");}).join(" · "));
}

/* ================= Logo-Verzeichnis =================
   butler.anbieter_logos: Name, Suchwörter, Bild. Für alle lesbar, pflegen dürfen
   nur App-Admins (butler.app_admins). Erstausstattung liegt als PNG unter logos/,
   Nachträge im öffentlichen Bucket „anbieter-logos“. Vorrang vor den
   eingebetteten Markenzeichen aus 19-logos.js. */
var LOGO_REG=[],LOGO_CACHE={},IST_APP_ADMIN=false;
var LOGO_BUCKET="anbieter-logos",EDGE_LOGO="allhome-logo";

async function ladeLogos(){
  try{
    var r=await sb.from("anbieter_logos").select("id,name,muster,domain,bild_url,aktiv,updated_at").order("name",{ascending:true});
    LOGO_REG=(r&&!r.error&&r.data)?r.data:[];
  }catch(e){LOGO_REG=[];}
  LOGO_CACHE={};
}
async function ladeAppAdmin(){
  IST_APP_ADMIN=false;if(!me)return;
  try{
    var r=await sb.from("app_admins").select("user_id").eq("user_id",me.id).maybeSingle();
    IST_APP_ADMIN=!!(r&&!r.error&&r.data);
  }catch(e){}
}
/* Trifft ein Suchwort den Anbieternamen? Liefert die Länge des besten Treffers (0 = keiner).
   Wörter zählen nur als ganze Wörter; „=new“ trifft nur genau „NEW“. */
function normName(s){return String(s||"").toLowerCase().replace(/\s+/g," ").trim();}
function musterTrifft(muster,name){
  var n=normName(name),best=0,B=/[a-z0-9äöüß]/;
  if(!n)return 0;
  String(muster||"").split(",").forEach(function(w){
    w=normName(w);if(!w)return;
    if(w.charAt(0)==="="){if(n===w.slice(1).trim())best=Math.max(best,w.length+100);return;}
    var i=n.indexOf(w);
    while(i>=0){
      var vor=i?n.charAt(i-1):"",nach=n.charAt(i+w.length);
      if(!B.test(vor)&&!B.test(nach)){best=Math.max(best,w.length);break;}
      i=n.indexOf(w,i+1);
    }
  });
  return best;
}
function logoEintragVon(name){
  var k=normName(name);if(!k)return null;
  if(k in LOGO_CACHE)return LOGO_CACHE[k];
  var best=null,bp=0;
  LOGO_REG.forEach(function(e){
    if(!e.aktiv)return;
    var p=musterTrifft(e.muster,k);
    if(p>bp){bp=p;best=e;}
  });
  LOGO_CACHE[k]=best;
  return best;
}
/* Kachel mit Bild; fällt beim Ladefehler auf das Ersatzsymbol zurück (siehe unten) */
function logoBildKachel(e,ersatz,cls){
  return '<span class="'+(cls||"ai")+' logo bild" data-ersatz="'+esc(ersatz)+'" title="'+esc(e.name)+'">'+
    '<img class="logo-img" src="'+esc(e.bild_url)+'" alt="" loading="lazy" decoding="async"></span>';
}
document.addEventListener("error",function(ev){
  var img=ev.target;
  if(!img||!img.classList||!img.classList.contains("logo-img"))return;
  var sp=img.parentNode;if(!sp)return;
  sp.classList.remove("logo","bild");sp.innerHTML=sp.getAttribute("data-ersatz")||"";
},true);

/* ---- Verwaltung (nur App-Admins) ---- */
function anbieterOhneLogo(){
  var namen={},liste=[];
  /* Ausweise tragen den Namen der Person im Anbieterfeld – dafür gibt es kein Logo */
  CONTRACTS.forEach(function(c){if(c.anbieter&&!AUSWEIS_ARTEN[c.art])namen[c.anbieter.trim()]=1;});
  Object.keys(ENERGIE||{}).forEach(function(k){var e=ENERGIE[k];if(e&&e.anbieter)namen[String(e.anbieter).trim()]=1;});
  Object.keys(namen).sort().forEach(function(n){if(!logoEintragVon(n)&&!logoVon(n))liste.push(n);});
  return liste;
}
function viewLogos(){
  if(!IST_APP_ADMIN)return zurueck("#/mehr",t("Mehr"))+seitenTitel(t("Anbieter-Logos"))+
    '<section class="card"><p class="hint">'+t("Nur für App-Admins.")+'</p></section>';
  var ohne=anbieterOhneLogo();
  return zurueck("#/mehr",t("Mehr"))+seitenTitel(t("Anbieter-Logos"))+
    (ohne.length?'<div class="sect">'+t("Ohne Logo")+'<span class="more">'+ohne.length+'</span></div>'+
      '<section class="card"><div class="dlist">'+ohne.map(function(n){
        return '<button class="drow3" data-a="logo-neu" data-name="'+esc(n)+'"><span class="di">'+ic("plus",16)+'</span>'+
          '<span class="db"><span class="dn">'+esc(n)+'</span><span class="dm"><span>'+t("Logo hinzufügen")+'</span></span></span>'+
          '<span class="go">'+ic("right",16)+'</span></button>';
      }).join("")+'</div></section>':"")+
    '<div class="sect">'+t("Verzeichnis")+'<span class="more">'+LOGO_REG.length+'</span></div>'+
    '<div class="filt"><input class="inp" id="lsuche" type="search" placeholder="'+esc(t("Anbieter suchen"))+'" aria-label="'+esc(t("Anbieter suchen"))+'" autocomplete="off"></div>'+
    '<section class="card"><div class="dlist" id="lliste">'+LOGO_REG.map(function(e){
      return '<button class="drow3'+(e.aktiv?"":" aus")+'" data-a="logo-edit" data-id="'+esc(e.id)+'" data-such="'+esc(normName(e.name+" "+e.muster))+'">'+
        logoBildKachel(e,ic("doc",16),"di")+
        '<span class="db"><span class="dn">'+esc(e.name)+'</span><span class="dm"><span>'+esc(e.muster)+'</span>'+
        (e.aktiv?"":'<span class="pill">'+t("aus")+'</span>')+'</span></span>'+
        '<span class="go">'+ic("pencil",16)+'</span></button>';
    }).join("")+'</div></section>'+
    '<div class="factions"><button class="btn" data-a="logo-neu">'+ic("plus")+' '+t("Neues Logo")+'</button></div>';
}
/* Live-Filter der Liste ohne neu zu zeichnen */
function logoFilter(q){
  q=normName(q);
  document.querySelectorAll("#lliste .drow3").forEach(function(b){
    b.hidden=!!q&&String(b.getAttribute("data-such")||"").indexOf(q)<0;
  });
}
function logoTreffer(muster){
  var namen={};
  CONTRACTS.forEach(function(c){if(c.anbieter&&musterTrifft(muster,c.anbieter))namen[c.anbieter]=1;});
  var l=Object.keys(namen);
  return l.length?t("Trifft hier auf:")+" "+l.map(esc).join(", "):t("Trifft im aktuellen Haus auf keinen Vertrag.");
}
var LOGO_FORM=null;
function logoFormular(id,vorName){
  var e=id?LOGO_REG.find(function(x){return x.id===id;}):null;
  var name=e?e.name:(vorName||"");
  var muster=e?e.muster:normName(String(vorName||"").split(/[\s,]+/).find(function(w){return w.length>2;})||"");
  LOGO_FORM={id:e?e.id:null,url:e?e.bild_url:""};
  openModal('<h2 class="mhead">'+(e?t("Logo bearbeiten"):t("Neues Logo"))+'</h2>'+
    '<form data-form="logo">'+
      '<div class="lvor"><span class="ai logo bild" id="l_vorschau">'+(LOGO_FORM.url?'<img src="'+esc(LOGO_FORM.url)+'" alt="">':ic("doc",18))+'</span>'+
        '<div class="lvb"><button class="btn ghost sm" type="button" data-a="logo-datei">'+ic("folder",16)+' '+t("Bild hochladen")+'</button>'+
        '<input type="file" id="l_file" accept="image/png,image/jpeg,image/webp" hidden></div></div>'+
      fld(t("Name"),'<input class="inp" id="l_name" maxlength="80" value="'+esc(name)+'" required>')+
      fld(t("Suchwörter (mit Komma)"),'<input class="inp" id="l_muster" maxlength="300" value="'+esc(muster)+'" autocomplete="off">')+
      '<p class="hint" id="l_treffer" style="margin:-4px 4px 12px">'+logoTreffer(muster)+'</p>'+
      fld(t("Website"),'<div class="inrow"><input class="inp" id="l_domain" maxlength="120" value="'+esc(e&&e.domain||"")+'" placeholder="axa.de" autocomplete="off" inputmode="url">'+
        '<button class="btn ghost" type="button" data-a="logo-holen">'+ic("globe",16)+' '+t("Holen")+'</button></div>')+
      '<label class="chk"><input type="checkbox" id="l_aktiv"'+(!e||e.aktiv?" checked":"")+'> '+t("Aktiv")+'</label>'+
      '<div class="factions">'+
        '<button class="btn" type="submit">'+ic("check")+' '+t("Speichern")+'</button>'+
        (e?'<button class="btn danger" type="button" data-a="logo-del" data-id="'+esc(e.id)+'">'+ic("trash")+' '+t("Löschen")+'</button>':"")+
        '<button class="btn ghost" type="button" data-a="modal-close">'+t("Abbrechen")+'</button>'+
      '</div>'+
    '</form>');
}
function logoVorschau(url){
  LOGO_FORM.url=url;
  var v=$("#l_vorschau");if(v)v.innerHTML='<img src="'+esc(url)+'" alt="">';
}
async function logoHolen(){
  var dom=val("l_domain");
  if(!dom){toast(t("Bitte zuerst die Website eintragen, z. B. axa.de."),true);return;}
  var k=document.querySelector('[data-a="logo-holen"]');if(k){k.disabled=true;}
  try{
    var b=await edgeRuf(EDGE_LOGO,{domain:dom});
    logoVorschau(b.url);
    toastOk(t("Logo gefunden"));
  }catch(e){toast(errMsg(e),true);}
  finally{if(k)k.disabled=false;}
}
/* Hochgeladenes Bild auf 128×128 PNG bringen (einheitlich, klein, ohne Metadaten) */
function logoVerkleinern(file){
  return new Promise(function(ok,fehler){
    var url=URL.createObjectURL(file),img=new Image();
    img.onload=function(){
      var cv=document.createElement("canvas");cv.width=128;cv.height=128;
      var s=Math.min(128/img.naturalWidth,128/img.naturalHeight),w=img.naturalWidth*s,h=img.naturalHeight*s;
      cv.getContext("2d").drawImage(img,(128-w)/2,(128-h)/2,w,h);
      URL.revokeObjectURL(url);
      cv.toBlob(function(b){b?ok(b):fehler(new Error(t("Bild konnte nicht verarbeitet werden.")));},"image/png");
    };
    img.onerror=function(){URL.revokeObjectURL(url);fehler(new Error(t("Bildformat wird nicht unterstützt. Bitte PNG, JPG oder WebP.")));};
    img.src=url;
  });
}
async function logoDatei(file){
  if(!file)return;
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)){toast(t("Bildformat wird nicht unterstützt. Bitte PNG, JPG oder WebP."),true);return;}
  if(file.size>5*1024*1024){toast(t("Das Bild ist zu groß (max. 5 MB)."),true);return;}
  try{
    var blob=await logoVerkleinern(file);
    var pfad="upload-"+pfadName(val("l_name")||"logo").toLowerCase()+"-"+Date.now()+".png";
    var up=await sb.storage.from(LOGO_BUCKET).upload(pfad,blob,{contentType:"image/png",upsert:false});
    if(up.error)throw up.error;
    logoVorschau(sb.storage.from(LOGO_BUCKET).getPublicUrl(pfad).data.publicUrl);
    toastOk(t("Bild übernommen"));
  }catch(e){toast(t("Hochladen fehlgeschlagen")+": "+errMsg(e),true);}
}
async function logoSpeichern(){
  var name=val("l_name"),muster=val("l_muster"),dom=val("l_domain").toLowerCase().replace(/^https?:\/\//,"").replace(/[\/?#].*$/,"").replace(/^www\./,"");
  var aktiv=!!($("#l_aktiv")&&$("#l_aktiv").checked);
  if(!name||!muster){toast(t("Name und mindestens ein Suchwort angeben."),true);return;}
  if(!LOGO_FORM||!LOGO_FORM.url){toast(t("Bitte ein Bild hochladen oder von der Website holen."),true);return;}
  var reihe={name:name,muster:muster,domain:dom||null,bild_url:LOGO_FORM.url,aktiv:aktiv,updated_at:new Date().toISOString()};
  try{
    var r=LOGO_FORM.id?await sb.from("anbieter_logos").update(reihe).eq("id",LOGO_FORM.id)
                      :await sb.from("anbieter_logos").insert(reihe);
    if(r.error)throw r.error;
    closeModal(true);await ladeLogos();render();
    toastOk(t("Gespeichert"));
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
async function logoLoeschen(id){
  var e=LOGO_REG.find(function(x){return x.id===id;});if(!e)return;
  if(!await rueckfrage({titel:tf("Logo „{0}“ löschen?",e.name),ja:t("Logo löschen"),gefahr:true}))return;
  try{
    var r=await sb.from("anbieter_logos").delete().eq("id",id);
    if(r.error)throw r.error;
    var m=String(e.bild_url).split("/"+LOGO_BUCKET+"/")[1];
    if(m)await nebenbei("Logo-Datei",function(){return sb.storage.from(LOGO_BUCKET).remove([decodeURIComponent(m)]);});
    closeModal(true);await ladeLogos();render();
    toast(t("Gelöscht"));
  }catch(x){toast(t("Löschen fehlgeschlagen")+": "+errMsg(x),true);}
}

/* ================= KI-Kosten (nur Admins des Hauses) =================
   Das Protokoll public.ai_calls schreiben die Edge Functions (All-Home und AllTrack);
   lesen dürfen es nur Admins des Hauses (RLS über my_admin_household_ids). */
var USD_EUR=0.86;   /* grobe Umrechnung – Anthropic rechnet in US-Dollar ab */
var KI_ZWECK={"allhome-extract":"Dokument auslesen",
  "allhome-translate":"Übersetzung","allhome-text":"Volltext für die Suche","allhome-nk":"Nebenkosten auslesen","allhome-nk-bewertung":"Nebenkosten einschätzen","allhome-nk-analyse":"Nebenkosten-Analyse","allhome-nk-frage":"Nebenkosten-Rückfrage","allhome-lernen":"KI-Lernlauf","allhome-pruefen":"KI-Prüflauf",zaehler:"AllTrack · Zählerfoto",tarif:"AllTrack · Tarif",abrechnung:"AllTrack · Jahresabrechnung",dokument:"AllTrack · Dokument"};
var KI_MODELLNAME={"claude-haiku-5-5":"Haiku 5.5","claude-haiku-4-5":"Haiku 4.5","claude-sonnet-5-5":"Sonnet 5.5","claude-opus-5-5":"Opus 5.5"};
var KI_KOSTEN=null;   /* {hh, zeilen, fehler, am, laedt} */
function kiEur(usd){
  var e=(Number(usd)||0)*USD_EUR;
  return e<1?"≈ "+num(e*100,e*100<10?1:0)+" ct":"≈ "+eur(e);
}
function kiModell(id){var m=String(id||"");for(var k in KI_MODELLNAME)if(m.indexOf(k)===0)return KI_MODELLNAME[k];return m||"–";}
function datumZeit(iso){var d=new Date(iso);return isNaN(d)?"–":fmtDate(tsTag(iso))+", "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");}
/* Jeder Seitenwechsel macht die Liste alt – beim nächsten Öffnen kommt sie frisch */
window.addEventListener("hashchange",function(){if(KI_KOSTEN)KI_KOSTEN.am=0;});
function neuesteZuerst(a,b){return (Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0);}
async function ladeKiKosten(){
  var hh=HH?HH.id:null;
  /* Beim erneuten Öffnen bleibt die bisherige Liste stehen, bis die frische da ist */
  if(!KI_KOSTEN||KI_KOSTEN.hh!==hh)KI_KOSTEN={hh:hh,zeilen:null,fehler:null};
  var k=KI_KOSTEN;k.laedt=true;
  try{
    var r=await sbPub.from("ai_calls").select("created_at,user_id,user_email,mode,level,model,input_tokens,output_tokens,cost_usd,ok")
      .eq("household_id",hh).order("created_at",{ascending:false}).limit(500);
    if(r.error)throw r.error;
    k.zeilen=(r.data||[]).slice().sort(neuesteZuerst);k.fehler=null;
  }catch(e){k.fehler=errMsg(e);if(!k.zeilen)k.zeilen=[];}
  k.am=Date.now();k.laedt=false;
  if(route().name==="kikosten")render();
}
function viewKiKosten(){
  var kopf=zurueck("#/mehr",t("Mehr"))+seitenTitel(t("KI-Kosten"));
  if(!HH||!ichAdmin(HH.id))return kopf+'<section class="card"><p class="hint">'+t("Nur für Admins des Hauses.")+'</p></section>';
  /* Neu laden, sobald die Liste älter als 10 s ist – sonst fehlen Auswertungen, die seit dem letzten Öffnen dazukamen */
  if(!KI_KOSTEN||KI_KOSTEN.hh!==HH.id||(!KI_KOSTEN.laedt&&Date.now()-(KI_KOSTEN.am||0)>10000))ladeKiKosten();
  if(!KI_KOSTEN.zeilen)return kopf+LAEDT_KARTE;
  var z=KI_KOSTEN.zeilen,monat=todayISO().slice(0,7);
  var summe=function(l){return l.reduce(function(s,r){return s+(Number(r.cost_usd)||0);},0);};
  var imMonat=z.filter(function(r){return String(r.created_at).slice(0,7)===monat;});
  var wer={};
  z.forEach(function(r){var k=r.user_email||t("ehemaliges Mitglied");(wer[k]=wer[k]||{alle:[],monat:[]}).alle.push(r);
    if(String(r.created_at).slice(0,7)===monat)wer[k].monat.push(r);});
  return kopf+
    (KI_KOSTEN.fehler?fehlerKarte(KI_KOSTEN.fehler):"")+
    '<div class="kpis">'+
      '<div class="kpi"><div class="kl">'+t("Dieser Monat")+'</div><div class="kv">'+kiEur(summe(imMonat))+'</div><div class="ks">'+tn(imMonat.length,"{0} Auswertung","{0} Auswertungen")+'</div></div>'+
      '<div class="kpi"><div class="kl">'+t("Gesamt")+'</div><div class="kv">'+kiEur(summe(z))+'</div><div class="ks">'+tn(z.length,"{0} Auswertung","{0} Auswertungen")+'</div></div>'+
    '</div>'+
    (z.length
      ?'<div class="sect">'+t("Nach Person")+'</div><section class="card"><div class="dlist">'+
          Object.keys(wer).sort(function(a,b){return summe(wer[b].alle)-summe(wer[a].alle);}).map(function(k){
            var w=wer[k];
            return '<div class="drow3"><span class="di">'+ic("user",18)+'</span>'+
              '<span class="db"><span class="dn">'+esc(k)+'</span><span class="dm"><span>'+tn(w.alle.length,"{0} Auswertung","{0} Auswertungen")+
              ' · '+tf("{0} diesen Monat",w.monat.length)+'</span></span></span><span class="kibetrag">'+kiEur(summe(w.alle))+'</span></div>';
          }).join("")+'</div></section>'+
        '<div class="sect">'+t("Einzelne Auswertungen")+'</div><section class="card"><div class="dlist">'+
          z.slice(0,150).map(function(r){
            return '<div class="drow3"><span class="db"><span class="dn">'+esc(t(KI_ZWECK[r.mode]||r.mode||"KI"))+
                (r.ok===false?' <span class="pill">'+t("Fehler")+'</span>':"")+'</span>'+
              '<span class="dm"><span>'+datumZeit(r.created_at)+'</span><span>'+esc(r.user_email||t("ehemaliges Mitglied"))+'</span></span>'+
              '<span class="dm"><span>'+esc(kiModell(r.model))+'</span><span>'+num(Number(r.input_tokens)||0,0)+' / '+num(Number(r.output_tokens)||0,0)+' Tokens</span></span></span>'+
              '<span class="kibetrag">'+kiEur(r.cost_usd)+'</span></div>';
          }).join("")+'</div></section>'
      :'<section class="card"><div class="empty"><div class="ei">'+ic("sparkles",28)+'</div><h2>'+t("Noch keine KI-Auswertungen")+'</h2></div></section>')+
    '<p class="hint" style="text-align:center;margin-top:14px">'+tf("Umgerechnet aus US-Dollar (1 $ ≈ {0} €).",String(USD_EUR).replace(".",","))+'</p>'+
    '<p class="hint" style="text-align:center;margin-top:4px">'+esc(kiStufenLegende())+'</p>';
}

/* ================= Scanner: Bildkern =================
   Reine Rechenfunktionen auf Bildpuffern {w,h,d} (d = RGBA, Uint8ClampedArray) –
   ohne DOM, damit sie sich auch außerhalb des Browsers prüfen lassen.
   Ablauf: Kanten (Canny, farbig) → Geraden (Hough) → bestes Viereck → Ecken
   verfeinern → entzerren (Homographie) → Filter → JPEG (Browser) → PDF. */
var SCAN_DPI=200,SCAN_A4_LANG=2339;         /* A4 bei 200 dpi: 1654 × 2339 Pixel */

function sbBild(w,h){return {w:w,h:h,d:new Uint8ClampedArray(w*h*4)};}
/* Verkleinern über Flächenmittel (für die Erkennung; im Browser macht es die Leinwand) */
function sbLum(img){
  var n=img.w*img.h,L=new Float32Array(n),d=img.d;
  for(var i=0,j=0;i<n;i++,j+=4)L[i]=0.299*d[j]+0.587*d[j+1]+0.114*d[j+2];
  return L;
}
/* Gauß 5×5 (1 4 6 4 1), getrennt in zwei Durchgänge */
function sbWeich(a,w,h){
  var tmp=new Float32Array(a.length),o=new Float32Array(a.length),x,y,i;
  for(y=0;y<h;y++){var r=y*w;for(x=0;x<w;x++){
    var x1=x>0?x-1:0,x2=x>1?x-2:0,x3=x<w-1?x+1:w-1,x4=x<w-2?x+2:w-1;
    tmp[r+x]=(a[r+x2]+4*a[r+x1]+6*a[r+x]+4*a[r+x3]+a[r+x4])/16;}}
  for(y=0;y<h;y++){var y1=y>0?y-1:0,y2=y>1?y-2:0,y3=y<h-1?y+1:h-1,y4=y<h-2?y+2:h-1;
    for(x=0;x<w;x++){i=y*w+x;o[i]=(tmp[y2*w+x]+4*tmp[y1*w+x]+6*tmp[i]+4*tmp[y3*w+x]+tmp[y4*w+x])/16;}}
  return o;
}

/* Glättung 3×3 (1 2 1) – reicht nach dem Verkleinern und kostet ein Drittel */
function sbWeich3(a,w,h){
  var tmp=new Float32Array(a.length),o=new Float32Array(a.length),x,y,r;
  for(y=0;y<h;y++){r=y*w;tmp[r]=(3*a[r]+a[r+1])/4;tmp[r+w-1]=(3*a[r+w-1]+a[r+w-2])/4;
    for(x=1;x<w-1;x++)tmp[r+x]=(a[r+x-1]+2*a[r+x]+a[r+x+1])/4;}
  for(x=0;x<w;x++){o[x]=(3*tmp[x]+tmp[x+w])/4;o[(h-1)*w+x]=(3*tmp[(h-1)*w+x]+tmp[(h-2)*w+x])/4;}
  for(y=1;y<h-1;y++){r=y*w;for(x=0;x<w;x++)o[r+x]=(tmp[r+x-w]+2*tmp[r+x]+tmp[r+x+w])/4;}
  return o;
}
/* ---- Kanten: Sobel je Farbkanal (der stärkste zählt), dünnen, Hysterese ----
   Farbig, weil helles Papier auf hellem Tisch oft nur im Farbton abweicht. */
function sbKanten(img){
  var w=img.w,h=img.h,n=w*h,d=img.d,k=[new Float32Array(n),new Float32Array(n),new Float32Array(n)],c,i;
  for(i=0;i<n;i++){k[0][i]=d[i*4];k[1][i]=d[i*4+1];k[2][i]=d[i*4+2];}
  for(c=0;c<3;c++)k[c]=sbWeich3(k[c],w,h);
  var mag=new Float32Array(n),gx=new Float32Array(n),gy=new Float32Array(n);
  var R=k[0],Gc=k[1],Bc=k[2];
  for(var y=1;y<h-1;y++)for(var x=1;x<w-1;x++){
    i=y*w+x;var a=i-w,z=i+w;
    var rx=(R[a+1]+2*R[i+1]+R[z+1])-(R[a-1]+2*R[i-1]+R[z-1]),ry=(R[z-1]+2*R[z]+R[z+1])-(R[a-1]+2*R[a]+R[a+1]);
    var hx=(Gc[a+1]+2*Gc[i+1]+Gc[z+1])-(Gc[a-1]+2*Gc[i-1]+Gc[z-1]),hy=(Gc[z-1]+2*Gc[z]+Gc[z+1])-(Gc[a-1]+2*Gc[a]+Gc[a+1]);
    var bx=(Bc[a+1]+2*Bc[i+1]+Bc[z+1])-(Bc[a-1]+2*Bc[i-1]+Bc[z-1]),by=(Bc[z-1]+2*Bc[z]+Bc[z+1])-(Bc[a-1]+2*Bc[a]+Bc[a+1]);
    var mr=rx*rx+ry*ry,mg=hx*hx+hy*hy,mb=bx*bx+by*by;
    if(mr>=mg&&mr>=mb){gx[i]=rx;gy[i]=ry;mag[i]=Math.sqrt(mr)/4;}
    else if(mg>=mb){gx[i]=hx;gy[i]=hy;mag[i]=Math.sqrt(mg)/4;}
    else{gx[i]=bx;gy[i]=by;mag[i]=Math.sqrt(mb)/4;}
  }
  /* dünnen: nur das Maximum quer zur Kante bleibt */
  var nms=new Float32Array(n),hist=new Uint32Array(256),cnt=0;
  for(y=1;y<h-1;y++)for(x=1;x<w-1;x++){
    i=y*w+x;var m0=mag[i];if(m0<2)continue;
    var ax=Math.abs(gx[i]),ay=Math.abs(gy[i]),q,o1,o2;
    q=ay<=ax*0.4142?0:(ax<=ay*0.4142?2:(gx[i]*gy[i]>0?1:3));
    if(q===0){o1=i-1;o2=i+1;}else if(q===2){o1=i-w;o2=i+w;}
    else if(q===1){o1=i+w+1;o2=i-w-1;}else{o1=i+w-1;o2=i-w+1;}
    if(m0>=mag[o1]&&m0>=mag[o2]){nms[i]=m0;hist[Math.min(255,m0|0)]++;cnt++;}
  }
  /* Schwellen am Rauschen messen, nicht an der Schrift: Text liefert die stärksten
     Kanten und würde die schwache Blattkante (helles Papier auf hellem Tisch) sonst
     unter die Schwelle drücken. Median aller Pixel ≈ Rauschpegel (die meisten sind flach). */
  var hoch=255,sum=0,med=0,alle=new Uint32Array(256);
  for(var b=255;b>=0;b--){sum+=hist[b];if(sum>=cnt*0.12){hoch=b;break;}}
  for(i=0;i<n;i++)alle[Math.min(255,mag[i]*4|0)]++;
  sum=0;for(b=0;b<256;b++){sum+=alle[b];if(sum>=n*0.5){med=b/4;break;}}
  hoch=Math.max(7,Math.min(hoch,4*med+8));var tief=hoch*0.5;
  var kante=new Uint8Array(n),stapel=[];
  for(i=0;i<n;i++)if(nms[i]>=hoch){kante[i]=1;stapel.push(i);}
  while(stapel.length){var p=stapel.pop(),px=p%w,py=(p-px)/w;
    for(var dy=-1;dy<=1;dy++)for(var dx=-1;dx<=1;dx++){
      var qx=px+dx,qy=py+dy;if(qx<0||qy<0||qx>=w||qy>=h)continue;
      var qi=qy*w+qx;if(!kante[qi]&&nms[qi]>=tief){kante[qi]=1;stapel.push(qi);}}}
  var ux=new Float32Array(n),uy=new Float32Array(n);
  for(i=0;i<n;i++)if(kante[i]){var gl=Math.sqrt(gx[i]*gx[i]+gy[i]*gy[i])||1;ux[i]=gx[i]/gl;uy[i]=gy[i]/gl;}
  return {w:w,h:h,kante:kante,mag:mag,gx:gx,gy:gy,ux:ux,uy:uy};
}

/* ---- Geraden: Hough, jeder Kantenpunkt stimmt nur nahe seiner Gradientenrichtung ab ---- */
function sbGeraden(K,maxN){
  var w=K.w,h=K.h,NT=180,D=Math.ceil(Math.sqrt(w*w+h*h)),NR=2*D+1;
  var acc=new Uint16Array(NT*NR),cs=new Float32Array(NT),sn=new Float32Array(NT),th;
  for(th=0;th<NT;th++){cs[th]=Math.cos(th*Math.PI/NT);sn[th]=Math.sin(th*Math.PI/NT);}
  var FEN=7;
  for(var y=0;y<h;y++)for(var x=0;x<w;x++){
    var i=y*w+x;if(!K.kante[i])continue;
    var a=Math.atan2(K.gy[i],K.gx[i]);if(a<0)a+=Math.PI;
    var t0=Math.round(a*NT/Math.PI);
    for(var dt=-FEN;dt<=FEN;dt++){
      th=((t0+dt)%NT+NT)%NT;
      var r=Math.round(x*cs[th]+y*sn[th])+D;acc[th*NR+r]++;
    }
  }
  /* Spitzen: lokale Maxima, dann Abstand halten (θ wickelt bei 180° mit ρ → −ρ) */
  var minV=Math.max(12,Math.round(Math.min(w,h)*0.12)),kand=[];
  for(th=0;th<NT;th++)for(var r2=1;r2<NR-1;r2++){
    var v=acc[th*NR+r2];if(v<minV)continue;
    var maxi=true;
    for(var u=-2;u<=2&&maxi;u++)for(var s=-2;s<=2;s++){
      if(!u&&!s)continue;var tt=th+u,rr=r2+s;
      if(tt<0){tt+=NT;rr=2*D-rr;}else if(tt>=NT){tt-=NT;rr=2*D-rr;}
      if(rr<0||rr>=NR)continue;
      var v2=acc[tt*NR+rr];if(v2>v||(v2===v&&(u<0||(u===0&&s<0)))){maxi=false;break;}
    }
    if(maxi)kand.push({t:th*Math.PI/NT,r:r2-D,v:v});
  }
  kand.sort(function(p,q){return q.v-p.v;});
  var aus=[];
  for(var k=0;k<kand.length&&aus.length<(maxN||24);k++){
    var L=kand[k],nah=false;
    for(var m=0;m<aus.length&&!nah;m++){
      var A=aus[m],dT=Math.abs(L.t-A.t),dR=Math.abs(L.r-A.r);
      if(dT>Math.PI/2){dT=Math.PI-dT;dR=Math.abs(L.r+A.r);}
      if(dT<5*Math.PI/180&&dR<Math.max(6,D*0.02))nah=true;
    }
    if(!nah)aus.push(L);
  }
  return aus;
}
function sbSchnitt(a,b){
  var c1=Math.cos(a.t),s1=Math.sin(a.t),c2=Math.cos(b.t),s2=Math.sin(b.t),det=c1*s2-s1*c2;
  if(Math.abs(det)<1e-6)return null;
  return [(a.r*s2-s1*b.r)/det,(c1*b.r-a.r*c2)/det];
}
/* Wo schneidet die Gerade die Bildmitte? (zum Ordnen oben/unten bzw. links/rechts) */
function sbLageY(L,x){var s=Math.sin(L.t);return Math.abs(s)<1e-6?null:(L.r-x*Math.cos(L.t))/s;}
function sbLageX(L,y){var c=Math.cos(L.t);return Math.abs(c)<1e-6?null:(L.r-y*Math.sin(L.t))/c;}

/* ---- Wie gut trägt eine Seite (p→q)? Kantenpunkte mit passender Richtung + Kontrast quer ---- */
function sbSeitenwert(K,img,L,p,q,mitte){
  var w=K.w,h=K.h,dx=q[0]-p[0],dy=q[1]-p[1],len=Math.sqrt(dx*dx+dy*dy);
  if(len<4)return {len:len,halt:0,kontrast:0,innen:0};
  var nx=-dy/len,ny=dx/len;
  /* Normale zeigt nach innen (zur Mitte des Vierecks) */
  var mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2;
  if((mitte[0]-mx)*nx+(mitte[1]-my)*ny<0){nx=-nx;ny=-ny;}
  var n=Math.floor(len),treffer=0,gezaehlt=0,kon=0,kn=0,inn=0,d=img.d;
  for(var s=0;s<=n;s+=2){
    var x=p[0]+dx*s/n,y=p[1]+dy*s/n,xi=Math.round(x),yi=Math.round(y);
    if(xi<1||yi<1||xi>=w-1||yi>=h-1)continue;
    gezaehlt++;
    var gut=false;
    for(var oy=-1;oy<=1&&!gut;oy++)for(var ox=-1;ox<=1;ox++){
      var i=(yi+oy)*w+xi+ox;
      if(K.kante[i]&&Math.abs(K.ux[i]*nx+K.uy[i]*ny)>0.85){gut=true;break;}
    }
    if(gut)treffer++;
    if(s%4===0){
      var ax=Math.round(x+nx*4),ay=Math.round(y+ny*4),bx=Math.round(x-nx*4),by=Math.round(y-ny*4);
      if(ax>=0&&ay>=0&&ax<w&&ay<h&&bx>=0&&by>=0&&bx<w&&by<h){
        var ia=(ay*w+ax)*4,ib=(by*w+bx)*4;
        kon+=(Math.abs(d[ia]-d[ib])+Math.abs(d[ia+1]-d[ib+1])+Math.abs(d[ia+2]-d[ib+2]))/3;
        inn+=(d[ia]+d[ia+1]+d[ia+2])/3-(d[ib]+d[ib+1]+d[ib+2])/3;kn++;
      }
    }
  }
  return {len:len,halt:gezaehlt?treffer/gezaehlt:0,kontrast:kn?kon/kn:0,innen:kn?inn/kn:0};
}
/* Anteil papierartiger Punkte im Inneren (hell, wenig Farbe) */
function sbPapieranteil(img,E,ref){
  /* 9×9 Stichpunkte; einer zählt als Papier, wenn in seiner Umgebung (±2 Pixel) Papier ist – sonst
     entscheidet bei textreichen Seiten der Zufall, ob das Raster gerade eine Textzeile trifft (gemessen:
     ±17 % für dasselbe Blatt, das überstimmte die Kanten) */
  var n=0,ja=0,d=img.d,w=img.w,h=img.h;
  function papier(xi,yi){
    if(xi<0||yi<0||xi>=w||yi>=h)return false;
    var i=(yi*w+xi)*4,mx=Math.max(d[i],d[i+1],d[i+2]),mn=Math.min(d[i],d[i+1],d[i+2]);
    /* Papier: hell und fast farblos – oder sehr hell und pastellfarben (gelber Durchschlag, rosa Formular) */
    return (mx>=ref*0.72&&(mx-mn)<=mx*0.28)||(mx>=ref*0.86&&(mx-mn)<=mx*0.45);
  }
  for(var a=1;a<10;a++)for(var b=1;b<10;b++){
    var u=a/10,v=b/10;
    var x=Math.round((1-u)*(1-v)*E[0][0]+u*(1-v)*E[1][0]+u*v*E[2][0]+(1-u)*v*E[3][0]);
    var y=Math.round((1-u)*(1-v)*E[0][1]+u*(1-v)*E[1][1]+u*v*E[2][1]+(1-u)*v*E[3][1]);
    if(x<0||y<0||x>=w||y>=h)continue;n++;
    if(papier(x,y)||papier(x,y-2)||papier(x,y+2)||papier(x-2,y)||papier(x+2,y))ja++;
  }
  return n?ja/n:0;
}
function sbFlaeche(E){var a=0;for(var i=0;i<4;i++){var p=E[i],q=E[(i+1)%4];a+=p[0]*q[1]-q[0]*p[1];}return Math.abs(a)/2;}
function sbKonvex(E){
  var vz=0;
  for(var i=0;i<4;i++){
    var a=E[i],b=E[(i+1)%4],c=E[(i+2)%4];
    var z=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
    if(Math.abs(z)<1e-9)return false;
    var sg=z>0?1:-1;if(!vz)vz=sg;else if(sg!==vz)return false;
  }
  return true;
}
function sbWinkelOk(E){
  for(var i=0;i<4;i++){
    var a=E[(i+3)%4],b=E[i],c=E[(i+1)%4];
    var ux=a[0]-b[0],uy=a[1]-b[1],vx=c[0]-b[0],vy=c[1]-b[1];
    var cosw=(ux*vx+uy*vy)/(Math.sqrt(ux*ux+uy*uy)*Math.sqrt(vx*vx+vy*vy)||1);
    if(Math.abs(cosw)>0.82)return false;     /* zwischen etwa 35° und 145° */
  }
  return true;
}

/* ---- Bestes Viereck im (kleinen) Bild. Ecken im Uhrzeigersinn ab oben links. ---- */
function sbViereck(img){
  var w=img.w,h=img.h,K=sbKanten(img),G=sbGeraden(K,28);
  var H=[],V=[];
  G.forEach(function(L){(Math.abs(L.t-Math.PI/2)<=Math.PI/4?H:V).push(L);});
  H=H.slice(0,9);V=V.slice(0,9);
  /* Helligkeit des Papiers: 92. Perzentil */
  var Lm=sbLum(img),hs=new Uint32Array(256);
  for(var i=0;i<Lm.length;i++)hs[Math.min(255,Lm[i]|0)]++;
  var ref=255,acc=0;for(var b=255;b>=0;b--){acc+=hs[b];if(acc>=Lm.length*0.08){ref=b;break;}}
  var rand=0.03,best=null,minFl=w*h*0.10;
  for(var a1=0;a1<H.length;a1++)for(var a2=a1+1;a2<H.length;a2++){
    var ya=sbLageY(H[a1],w/2),yb=sbLageY(H[a2],w/2);if(ya==null||yb==null||Math.abs(ya-yb)<h*0.12)continue;
    var oben=ya<yb?H[a1]:H[a2],unten=ya<yb?H[a2]:H[a1];
    for(var b1=0;b1<V.length;b1++)for(var b2=b1+1;b2<V.length;b2++){
      var xa=sbLageX(V[b1],h/2),xb=sbLageX(V[b2],h/2);if(xa==null||xb==null||Math.abs(xa-xb)<w*0.12)continue;
      var li=xa<xb?V[b1]:V[b2],re=xa<xb?V[b2]:V[b1];
      var E=[sbSchnitt(oben,li),sbSchnitt(oben,re),sbSchnitt(unten,re),sbSchnitt(unten,li)];
      if(E.some(function(p){return !p||p[0]<-w*rand||p[1]<-h*rand||p[0]>w*(1+rand)||p[1]>h*(1+rand);}))continue;
      if(!sbKonvex(E)||!sbWinkelOk(E))continue;
      var fl=sbFlaeche(E);if(fl<minFl)continue;
      var mitte=[(E[0][0]+E[1][0]+E[2][0]+E[3][0])/4,(E[0][1]+E[1][1]+E[2][1]+E[3][1])/4];
      var linien=[oben,re,unten,li],wert=0,schwach=false,haltSum=0;
      for(var s=0;s<4;s++){
        var sw=sbSeitenwert(K,img,linien[s],E[s],E[(s+1)%4],mitte);
        if(sw.halt<0.22){schwach=true;break;}
        haltSum+=sw.halt;
        var kf=0.55+0.45*Math.min(1,sw.kontrast/18)+0.25*Math.max(-1,Math.min(1,sw.innen/40));
        wert+=sw.len*sw.halt*kf;
      }
      if(schwach)continue;
      var pap=sbPapieranteil(img,E,ref);
      wert*=(0.45+pap);
      if(!best||wert>best.wert)best={ecken:E,wert:wert,halt:haltSum/4,papier:pap};
    }
  }
  if(!best)return null;
  var U=Math.max(w,h);
  best.ecken=best.ecken.map(function(p){return [Math.min(w,Math.max(0,p[0]))/w,Math.min(h,Math.max(0,p[1]))/h];});
  best.guete=Math.min(1,best.wert/(2*(w+h)*0.9));   /* ~1 = umlaufend klare Kante über fast das ganze Bild */
  best.U=U;
  return best;
}

/* ---- Ecken am größeren Bild nachschärfen: je Seite Kantenpunkte suchen, Gerade anpassen ---- */
function sbVerfeinern(img,ecken){
  var w=img.w,h=img.h,E=ecken.map(function(p){return [p[0]*w,p[1]*h];});
  var L=sbWeich(sbLum(img),w,h),diag=Math.sqrt(w*w+h*h),R=Math.max(4,Math.round(diag*0.012));
  var mitte=[(E[0][0]+E[1][0]+E[2][0]+E[3][0])/4,(E[0][1]+E[1][1]+E[2][1]+E[3][1])/4];
  function wert(x,y){var xi=x|0,yi=y|0;if(xi<0||yi<0||xi>=w-1||yi>=h-1)return null;
    var fx=x-xi,fy=y-yi,i=yi*w+xi;return L[i]*(1-fx)*(1-fy)+L[i+1]*fx*(1-fy)+L[i+w]*(1-fx)*fy+L[i+w+1]*fx*fy;}
  var geraden=[];
  for(var s=0;s<4;s++){
    var p=E[s],q=E[(s+1)%4],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.sqrt(dx*dx+dy*dy);
    var nx=-dy/len,ny=dx/len;if((mitte[0]-p[0])*nx+(mitte[1]-p[1])*ny<0){nx=-nx;ny=-ny;}
    var pts=[];
    for(var k=2;k<=38;k++){
      var bx=p[0]+dx*k/40,by=p[1]+dy*k/40,bestG=0,bestO=null;
      for(var o=-R;o<=R;o++){
        var a=wert(bx+nx*(o+1),by+ny*(o+1)),c=wert(bx+nx*(o-1),by+ny*(o-1));
        if(a==null||c==null)continue;
        var g=Math.abs(a-c);if(g>bestG){bestG=g;bestO=o;}
      }
      if(bestO!=null&&bestG>6)pts.push([bx+nx*bestO,by+ny*bestO]);
    }
    geraden.push(sbGeradeFit(pts));
  }
  var neu=[];
  for(s=0;s<4;s++){
    var A=geraden[(s+3)%4],B=geraden[s];
    var P=(A&&B)?sbSchnittPN(A,B):null;
    /* nur übernehmen, was plausibel nahe bleibt */
    if(!P||Math.abs(P[0]-E[s][0])>R*2.5||Math.abs(P[1]-E[s][1])>R*2.5)P=E[s];
    neu.push([Math.min(1,Math.max(0,P[0]/w)),Math.min(1,Math.max(0,P[1]/h))]);
  }
  return neu;
}
/* Gerade durch Punkte (Hauptachse), zweimal Ausreißer verwerfen. Rückgabe {px,py,dx,dy} */
function sbGeradeFit(pts){
  if(pts.length<8)return null;
  for(var runde=0;runde<6;runde++){
    var n=pts.length,mx=0,my=0;pts.forEach(function(p){mx+=p[0];my+=p[1];});mx/=n;my/=n;
    var sxx=0,syy=0,sxy=0;pts.forEach(function(p){var a=p[0]-mx,b=p[1]-my;sxx+=a*a;syy+=b*b;sxy+=a*b;});
    var th=0.5*Math.atan2(2*sxy,sxx-syy),dx=Math.cos(th),dy=Math.sin(th);
    if(runde===2)return {px:mx,py:my,dx:dx,dy:dy};
    var res=pts.map(function(p){return Math.abs((p[0]-mx)*(-dy)+(p[1]-my)*dx);});
    var gr=res.slice().sort(function(a,b){return a-b;})[Math.floor(n*0.7)]*2+0.75;
    var rest=pts.filter(function(p,i){return res[i]<=gr;});
    if(rest.length<8)return {px:mx,py:my,dx:dx,dy:dy};
    pts=rest;
  }
}
function sbSchnittPN(A,B){
  var det=A.dx*(-B.dy)-A.dy*(-B.dx);if(Math.abs(det)<1e-9)return null;
  var bx=B.px-A.px,by=B.py-A.py,s=(bx*(-B.dy)-by*(-B.dx))/det;
  return [A.px+A.dx*s,A.py+A.dy*s];
}

/* ---- Homographie: bildet die 4 Punkte src auf dst ab (3×3, h33 = 1) ---- */
function sbHomographie(src,dst){
  var A=[],bv=[];
  for(var i=0;i<4;i++){
    var x=src[i][0],y=src[i][1],u=dst[i][0],v=dst[i][1];
    A.push([x,y,1,0,0,0,-u*x,-u*y]);bv.push(u);
    A.push([0,0,0,x,y,1,-v*x,-v*y]);bv.push(v);
  }
  /* Gauß mit Pivotsuche */
  for(var c=0;c<8;c++){
    var p=c;for(var r=c+1;r<8;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;
    var tmp=A[c];A[c]=A[p];A[p]=tmp;var tb=bv[c];bv[c]=bv[p];bv[p]=tb;
    if(Math.abs(A[c][c])<1e-12)return null;
    for(r=0;r<8;r++){if(r===c)continue;var f=A[r][c]/A[c][c];
      for(var k=c;k<8;k++)A[r][k]-=f*A[c][k];bv[r]-=f*bv[c];}
  }
  var hh=[];for(c=0;c<8;c++)hh.push(bv[c]/A[c][c]);
  return [hh[0],hh[1],hh[2],hh[3],hh[4],hh[5],hh[6],hh[7],1];
}

/* ---- Wahres Seitenverhältnis aus der Perspektive (Zhang & He, Whiteboard-Scanning).
   Ecken in Pixeln (oben links, oben rechts, unten rechts, unten links), Bildmitte als
   Hauptpunkt. Liefert Breite/Höhe; rastet auf A4 und Scheckkarte ein. ---- */
function sbSeitenverhaeltnis(E,w,h){
  var breite=(sbAbstand(E[0],E[1])+sbAbstand(E[3],E[2]))/2,hoehe=(sbAbstand(E[0],E[3])+sbAbstand(E[1],E[2]))/2;
  var naiv=breite/hoehe,r=naiv;
  var u0=w/2,v0=h/2;
  var m1=[E[0][0],E[0][1],1],m2=[E[1][0],E[1][1],1],m3=[E[3][0],E[3][1],1],m4=[E[2][0],E[2][1],1];
  function kreuz(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
  function pkt(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
  var k2=pkt(kreuz(m1,m4),m3)/pkt(kreuz(m2,m4),m3),k3=pkt(kreuz(m1,m4),m2)/pkt(kreuz(m3,m4),m2);
  var n2=[k2*m2[0]-m1[0],k2*m2[1]-m1[1],k2*m2[2]-m1[2]],n3=[k3*m3[0]-m1[0],k3*m3[1]-m1[1],k3*m3[2]-m1[2]];
  var nn=n2[2]*n3[2],U=Math.max(w,h);
  /* Laufen zwei Gegenseiten (fast) parallel, liegt ein Fluchtpunkt im Unendlichen –
     dann ist die Brennweite aus dem Bild nicht bestimmbar. Dann gilt eine typische
     Handy-Hauptkamera (rund 26 mm KB ≙ 0,8 × lange Bildseite). */
  function winkel(a,b,c,d){var u1=b[0]-a[0],v1=b[1]-a[1],u2=c[0]-d[0],v2=c[1]-d[1];
    var w0=Math.abs(Math.atan2(u1*v2-v1*u2,u1*u2+v1*v2));return Math.min(w0,Math.PI-w0);}   /* Richtung egal: 0 und 180° sind beide parallel */
  var parallel=Math.min(winkel(E[0],E[1],E[2],E[3]),winkel(E[0],E[3],E[1],E[2]))<0.05;
  if(isFinite(k2)&&isFinite(k3)&&Math.abs(nn)>1e-9){
    var f2=-((n2[0]*n3[0]-(n2[0]*n3[2]+n2[2]*n3[0])*u0+n2[2]*n3[2]*u0*u0)+
             (n2[1]*n3[1]-(n2[1]*n3[2]+n2[2]*n3[1])*v0+n2[2]*n3[2]*v0*v0))/nn;
    /* nur glauben, wenn die Brennweite plausibel ist (0,5 … 2 lange Bildseiten) */
    if(parallel||!(f2>0&&Math.sqrt(f2)>0.5*U&&Math.sqrt(f2)<2*U))f2=0.64*U*U;
    var q=function(n){var a=(n[0]-u0*n[2]),b=(n[1]-v0*n[2]);return (a*a+b*b)/f2+n[2]*n[2];};
    var rr=Math.sqrt(q(n2)/q(n3));
    if(isFinite(rr)&&rr>0.2&&rr<5&&Math.abs(Math.log(rr/naiv))<0.5)r=rr;
  }
  var A4=1/Math.SQRT2,KARTE=85.6/53.98;
  [[A4,0.045],[1/A4,0.045],[KARTE,0.03],[1/KARTE,0.03]].forEach(function(z){
    if(Math.abs(r-z[0])/z[0]<z[1])r=z[0];
  });
  return r;
}
function sbAbstand(a,b){var dx=a[0]-b[0],dy=a[1]-b[1];return Math.sqrt(dx*dx+dy*dy);}
/* Zielgröße: höchstens A4 bei 200 dpi auf der langen Seite, nie größer als die Quelle */
function sbZielgroesse(E,w,h){
  var r=sbSeitenverhaeltnis(E,w,h);
  var lang=Math.max(sbAbstand(E[0],E[1]),sbAbstand(E[3],E[2]),sbAbstand(E[0],E[3]),sbAbstand(E[1],E[2]));
  lang=Math.min(SCAN_A4_LANG,Math.round(lang));
  return r>=1?{w:lang,h:Math.max(1,Math.round(lang/r))}:{w:Math.max(1,Math.round(lang*r)),h:lang};
}

/* ---- Entzerren: jedes Zielpixel über die Homographie in der Quelle nachschlagen (bilinear) ---- */
function sbEntzerren(img,E,ow,oh){
  var H=sbHomographie([[0,0],[ow,0],[ow,oh],[0,oh]],E);
  var o=sbBild(ow,oh),s=img.d,d=o.d,w=img.w,h=img.h;
  for(var v=0;v<oh;v++){
    var vv=v+0.5;
    for(var u=0;u<ow;u++){
      var uu=u+0.5,z=H[6]*uu+H[7]*vv+1;
      var x=(H[0]*uu+H[1]*vv+H[2])/z-0.5,y=(H[3]*uu+H[4]*vv+H[5])/z-0.5;
      if(x<0)x=0;if(y<0)y=0;if(x>w-1.001)x=w-1.001;if(y>h-1.001)y=h-1.001;
      var xi=x|0,yi=y|0,fx=x-xi,fy=y-yi,i=(yi*w+xi)*4,j=(v*ow+u)*4;
      var a=(1-fx)*(1-fy),b=fx*(1-fy),c=(1-fx)*fy,e=fx*fy,w4=w*4;
      d[j]=s[i]*a+s[i+4]*b+s[i+w4]*c+s[i+w4+4]*e;
      d[j+1]=s[i+1]*a+s[i+5]*b+s[i+w4+1]*c+s[i+w4+5]*e;
      d[j+2]=s[i+2]*a+s[i+6]*b+s[i+w4+2]*c+s[i+w4+6]*e;
      d[j+3]=255;
    }
  }
  return o;
}
/* Vierteldrehungen im Uhrzeigersinn */
function sbDrehen(img,q){
  q=((q%4)+4)%4;if(!q)return img;
  var w=img.w,h=img.h,ow=q%2?h:w,oh=q%2?w:h,o=sbBild(ow,oh),s=new Uint32Array(img.d.buffer,img.d.byteOffset,w*h),d=new Uint32Array(o.d.buffer);
  for(var y=0;y<h;y++)for(var x=0;x<w;x++){
    var nx,ny;
    if(q===1){nx=h-1-y;ny=x;}else if(q===2){nx=w-1-x;ny=h-1-y;}else{nx=y;ny=w-1-x;}
    d[ny*ow+nx]=s[y*w+x];
  }
  return o;
}

/* ---- Papierfarbe je Bereich schätzen (Schatten, Farbstich) ----
   Je Block die hellsten 15 % mitteln; Blöcke, die viel dunkler sind als ihre
   Nachbarn (Foto, Logo, Tabelle), übernehmen den Nachbar-Median. */
function sbPapierRaster(img){
  var w=img.w,h=img.h,d=img.d,B=Math.max(12,Math.round(Math.max(w,h)/48));
  var gw=Math.ceil(w/B),gh=Math.ceil(h/B),R=new Float32Array(gw*gh*3),Lg=new Float32Array(gw*gh);
  var hist=new Uint32Array(256);
  for(var gy=0;gy<gh;gy++)for(var gx=0;gx<gw;gx++){
    hist.fill(0);var x0=gx*B,y0=gy*B,x1=Math.min(w,x0+B),y1=Math.min(h,y0+B),n=0,x,y,i;
    for(y=y0;y<y1;y+=2)for(x=x0;x<x1;x+=2){i=(y*w+x)*4;hist[(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2])|0]++;n++;}
    var gr=255,acc=0;for(var b=255;b>=0;b--){acc+=hist[b];if(acc>=n*0.15){gr=b;break;}}
    var r=0,g=0,bb=0,m=0;
    for(y=y0;y<y1;y+=2)for(x=x0;x<x1;x+=2){i=(y*w+x)*4;
      if((0.299*d[i]+0.587*d[i+1]+0.114*d[i+2])>=gr){r+=d[i];g+=d[i+1];bb+=d[i+2];m++;}}
    var k=gy*gw+gx;m=m||1;R[k*3]=r/m;R[k*3+1]=g/m;R[k*3+2]=bb/m;Lg[k]=0.299*R[k*3]+0.587*R[k*3+1]+0.114*R[k*3+2];
  }
  for(var runde=0;runde<3;runde++){
    var R2=R.slice(),L2=Lg.slice();
    for(gy=0;gy<gh;gy++)for(gx=0;gx<gw;gx++){
      var nb=[];
      for(var dy=-2;dy<=2;dy++)for(var dx=-2;dx<=2;dx++){
        var qx=gx+dx,qy=gy+dy;if(qx<0||qy<0||qx>=gw||qy>=gh||(!dx&&!dy))continue;nb.push(qy*gw+qx);}
      nb.sort(function(a,c){return Lg[a]-Lg[c];});
      var med=nb[Math.floor(nb.length*0.6)],k2=gy*gw+gx;
      if(Lg[k2]<Lg[med]*0.82){L2[k2]=Lg[med];R2[k2*3]=R[med*3];R2[k2*3+1]=R[med*3+1];R2[k2*3+2]=R[med*3+2];}
    }
    R=R2;Lg=L2;
  }
  /* glätten (3×3) */
  var S=new Float32Array(R.length);
  for(gy=0;gy<gh;gy++)for(gx=0;gx<gw;gx++){
    var s0=0,s1=0,s2=0,c=0;
    for(dy=-1;dy<=1;dy++)for(dx=-1;dx<=1;dx++){qx=gx+dx;qy=gy+dy;if(qx<0||qy<0||qx>=gw||qy>=gh)continue;
      var q=(qy*gw+qx)*3;s0+=R[q];s1+=R[q+1];s2+=R[q+2];c++;}
    var kk=(gy*gw+gx)*3;S[kk]=s0/c;S[kk+1]=s1/c;S[kk+2]=s2/c;
  }
  return {B:B,gw:gw,gh:gh,R:S};
}
/* Schwarzpunkt aus dem dunkelsten Prozent farbloser Pixel (normiert aufs Papier).
   Kräftige Schrift: wie gehabt. Blasse Vorlage (Thermobon, Bleistift, schwacher Toner): dorthin
   strecken, damit die Schrift dunkel wird. Fast so hell wie Papier (ab 0,82): Durchscheinendes
   der Rückseite oder eine leere Seite – das bleibt hell. Dazwischen weich überblenden. */
function sbSchwarzpunkt(p1){
  if(p1<=0.25)return Math.max(0.05,p1);
  if(p1<=0.78)return Math.min(0.62,p1);
  if(p1>=0.82)return 0.25;
  return 0.62-(p1-0.78)/0.04*0.37;
}
/* Schwarzweiß mit örtlicher Schwelle (Wolf/Jolion): folgt blasser Schrift und ungleichem Papier.
   Statistik auf 4×4-Zellen, Fenster rund 2,5 mm, Schwelle je Pixel bilinear – spart Speicher.
   N: Helligkeit normiert aufs Papier (1000 = Papier), tief: Schwarzpunkt der Seite. */
function sbSchwelle(N,w,h,od,tief){
  var q=4,cw=Math.ceil(w/q),ch=Math.ceil(h/q),nc=cw*ch,x,y,k;
  var S1=new Float32Array(nc),S2=new Float32Array(nc),C=new Float32Array(nc);
  for(y=0;y<h;y++){var zy=((y/q)|0)*cw;for(x=0;x<w;x++){var v=N[y*w+x]/1000;if(v>1.2)v=1.2;k=zy+((x/q)|0);S1[k]+=v;S2[k]+=v*v;C[k]++;}}
  var r=Math.max(2,Math.round(Math.max(w,h)/(q*110)));
  function kasten(A){
    var T=new Float32Array(nc),O=new Float32Array(nc),s0,i;
    for(y=0;y<ch;y++){var z=y*cw;s0=0;for(i=-r;i<=r;i++)s0+=A[z+Math.min(cw-1,Math.max(0,i))];
      for(x=0;x<cw;x++){T[z+x]=s0;s0+=A[z+Math.min(cw-1,x+r+1)]-A[z+Math.max(0,x-r)];}}
    for(x=0;x<cw;x++){s0=0;for(i=-r;i<=r;i++)s0+=T[Math.min(ch-1,Math.max(0,i))*cw+x];
      for(y=0;y<ch;y++){O[y*cw+x]=s0;s0+=T[Math.min(ch-1,y+r+1)*cw+x]-T[Math.max(0,y-r)*cw+x];}}
    return O;
  }
  var A1=kasten(S1),A2=kasten(S2),AC=kasten(C),Mi=new Float32Array(nc),Sd=new Float32Array(nc),hs=new Uint32Array(301);
  for(k=0;k<nc;k++){var m=A1[k]/AC[k],va=A2[k]/AC[k]-m*m;Mi[k]=m;Sd[k]=va>0?Math.sqrt(va):0;hs[Math.min(300,(Sd[k]*500)|0)]++;}
  /* größte örtliche Streuung (99,5 %), nach unten begrenzt: leere Seiten bleiben leer */
  var Rmax=0.08,acc=0;for(k=300;k>=0;k--){acc+=hs[k];if(acc>=nc*0.005){Rmax=Math.max(0.08,k/500);break;}}
  var M=tief,Tc=new Float32Array(nc);
  /* oben begrenzt auf die Mitte zwischen Schrift und Papier: sonst zählt der unscharfe Saum
     zur Schrift und die Buchstaben laufen zu */
  var deckel=M+0.5*(1-M);
  for(k=0;k<nc;k++){var tv=0.5*Mi[k]+0.5*M+0.5*(Sd[k]/Rmax)*(Mi[k]-M);Tc[k]=tv<deckel?tv:deckel;}
  /* weiche Kante (±0,03) statt harter Stufe – Schrift bleibt glatt */
  for(y=0;y<h;y++){
    var fy=(y+0.5)/q-0.5;if(fy<0)fy=0;if(fy>ch-1)fy=ch-1;var y0=fy|0,y1=Math.min(ch-1,y0+1),ay=fy-y0;
    for(x=0;x<w;x++){
      var fx=(x+0.5)/q-0.5;if(fx<0)fx=0;if(fx>cw-1)fx=cw-1;var x0=fx|0,x1=Math.min(cw-1,x0+1),ax=fx-x0;
      var T=(Tc[y0*cw+x0]*(1-ax)+Tc[y0*cw+x1]*ax)*(1-ay)+(Tc[y1*cw+x0]*(1-ax)+Tc[y1*cw+x1]*ax)*ay;
      var o=(N[y*w+x]/1000-T)/0.06+0.5;o=o<0?0:o>1?255:o*255;
      var j=(y*w+x)*4;od[j]=od[j+1]=od[j+2]=o;od[j+3]=255;
    }
  }
}
/* Korn glätten, Kanten erhalten: weicht ein Pixel kaum vom 3×3-Mittel ab, gilt das Mittel
   (weich überblendet bis zur Schwelle). Schrift weicht stärker ab und bleibt scharf. */
function sbGlaetten(G,O,w,h,schwelle){
  var x,y,i;
  for(i=0;i<w;i++){O[i]=G[i];O[(h-1)*w+i]=G[(h-1)*w+i];}
  for(y=1;y<h-1;y++){
    i=y*w;O[i]=G[i];O[i+w-1]=G[i+w-1];
    for(x=1,i=y*w+1;x<w-1;x++,i++){
      var v=G[i],m=(G[i-w-1]+G[i-w]+G[i-w+1]+G[i-1]+v+G[i+1]+G[i+w-1]+G[i+w]+G[i+w+1])/9;
      var a=1-Math.abs(v-m)/schwelle;O[i]=a>0?v+(m-v)*a:v;
    }
  }
}
/* ---- Filter: auto (Schatten weg, Papier weiß, Farben bleiben), grau, sw, original ---- */
function sbFilter(img,art){
  if(art==="original")return img;
  var w=img.w,h=img.h,d=img.d,P=sbPapierRaster(img),o=sbBild(w,h),od=o.d,n=w*h;
  var B=P.B,gw=P.gw,gh=P.gh,R=P.R,x,y,k,i,j;
  /* Papierfarbe für jede Spalte einer Zeile: erst zwischen den Blockzeilen, dann zwischen den Blockspalten */
  var zeile=new Float32Array(gw*3),bgR=new Float32Array(w),bgG=new Float32Array(w),bgB=new Float32Array(w);
  var gx0s=new Int32Array(w),fxs=new Float32Array(w);
  for(x=0;x<w;x++){var gxf=(x+0.5)/B-0.5;if(gxf<0)gxf=0;if(gxf>gw-1)gxf=gw-1;gx0s[x]=gxf|0;fxs[x]=gxf-(gxf|0);}
  function papierZeile(y){
    var gyf=(y+0.5)/B-0.5;if(gyf<0)gyf=0;if(gyf>gh-1)gyf=gh-1;
    var g0=gyf|0,g1=Math.min(gh-1,g0+1),fy=gyf-g0;
    for(k=0;k<gw*3;k++)zeile[k]=R[g0*gw*3+k]*(1-fy)+R[g1*gw*3+k]*fy;
    for(x=0;x<w;x++){
      var c0=gx0s[x]*3,c1=Math.min(gw-1,gx0s[x]+1)*3,fx=fxs[x];
      bgR[x]=Math.max(24,zeile[c0]*(1-fx)+zeile[c1]*fx);
      bgG[x]=Math.max(24,zeile[c0+1]*(1-fx)+zeile[c1+1]*fx);
      bgB[x]=Math.max(24,zeile[c0+2]*(1-fx)+zeile[c1+2]*fx);
    }
  }
  /* 1. Schwarzpunkt aus einer Stichprobe – nur farblose Pixel (Schrift) zählen: sonst wird
     ein großes farbiges Logo selbst zum „Schwarz“ und säuft ab (gemessen: Magenta → 6,6,6) */
  var hist=new Uint32Array(256),tot=0;
  for(y=1;y<h;y+=4){papierZeile(y);for(x=1;x<w;x+=4){j=(y*w+x)*4;
    var qr=d[j]/bgR[x],qg=d[j+1]/bgG[x],qb=d[j+2]/bgB[x],mx=Math.max(qr,qg,qb),mn=Math.min(qr,qg,qb);
    if(mx>0&&(mx-mn)>0.12*mx+0.04)continue;
    hist[Math.min(255,((0.299*qr+0.587*qg+0.114*qb)*200)|0)]++;tot++;}}
  var p1=0.05,acc=0;for(k=0;k<256;k++){acc+=hist[k];if(acc>=tot*0.01){p1=k/200;break;}}
  var tief=sbSchwarzpunkt(p1);
  sbFilter.p1=p1;   /* zum Nachmessen */
  /* 2. Kurve als Tabelle über den normierten Wert ×1000: Papier → weiß, Schrift → dunkel */
  var LUT=new Float32Array(1201),hoch=0.93,sw=art==="sw",grau=art==="grau";
  for(k=0;k<=1200;k++){var v=k/1000,t2=(v-tief)/(hoch-tief);t2=t2<0?0:t2>1?1:t2;LUT[k]=Math.pow(t2,1.18)*255;}
  /* a) Helligkeit normiert aufs Papier (×1000) für alle Pixel */
  var G=new Float32Array(n),Y=new Float32Array(n);
  for(y=0;y<h;y++){
    papierZeile(y);
    for(x=0,i=y*w;x<w;x++,i++){j=i*4;
      var gv=(0.299*d[j]/bgR[x]+0.587*d[j+1]/bgG[x]+0.114*d[j+2]/bgB[x])*1000;G[i]=gv>1200?1200:gv;}
  }
  /* b) Korn glätten, Kanten lassen (Ergebnis in Y) – die steile Kurve blasser Vorlagen
        machte aus dem Rauschen im Schatten sonst graue Punkte */
  sbGlaetten(G,Y,w,h,30);G=null;
  if(sw){sbSchwelle(Y,w,h,od,tief);return o;}
  /* c) Kurve und Farbe */
  for(y=0;y<h;y++){
    papierZeile(y);
    for(x=0,i=y*w;x<w;x++,i++){
      j=i*4;
      var nr=(d[j]/bgR[x]*1000)|0,ng=(d[j+1]/bgG[x]*1000)|0,nb=(d[j+2]/bgB[x]*1000)|0;
      if(nr>1200)nr=1200;if(ng>1200)ng=1200;if(nb>1200)nb=1200;
      /* Kurve nur auf die (geglättete) Helligkeit, Farbe als Abstand dazu – so kippt kein Farbton
         (vorher je Kanal: Magenta-Logo wurde rötlich) */
      var yn=(0.299*nr+0.587*ng+0.114*nb)|0,ly=LUT[Y[i]|0],r,g,bl;
      if(grau){r=g=bl=ly;}
      else{
        r=ly+(nr-yn)*0.28;g=ly+(ng-yn)*0.28;bl=ly+(nb-yn)*0.28;   /* 0,28 = 255/1000 × 1,1: Farben leicht kräftiger */
        /* Kräftige Farben (Logo, Stempel, Foto) nur aufhellen wie das Papier, nicht wie Schrift abdunkeln */
        var cmx=nr>ng?(nr>nb?nr:nb):(ng>nb?ng:nb),cmn=nr<ng?(nr<nb?nr:nb):(ng<nb?ng:nb);
        var sat=cmx>0?(cmx-cmn)/cmx:0;
        if(sat>0.15){
          var f=sat>=0.45?1:(sat-0.15)/0.3,lin=255/(hoch*1000);
          r+=(nr*lin-r)*f;g+=(ng*lin-g)*f;bl+=(nb*lin-bl)*f;
          ly=0.299*r+0.587*g+0.114*bl;
        }
      }
      od[j]=r;od[j+1]=g;od[j+2]=bl;od[j+3]=255;Y[i]=ly;
    }
  }
  /* 3. leicht nachschärfen (3×3-Mittel abziehen), damit Schrift nach dem Entzerren knackig bleibt */
  for(y=1;y<h-1;y++)for(x=1,i=y*w+1;x<w-1;x++,i++){
    var yv=Y[i];if(yv>=254.5)continue;
    var m=(Y[i-w-1]+Y[i-w]+Y[i-w+1]+Y[i-1]+yv+Y[i+1]+Y[i+w-1]+Y[i+w]+Y[i+w+1])/9;
    var dl=(yv-m)*0.6;if(dl>-0.5&&dl<0.5)continue;
    j=i*4;od[j]+=dl;od[j+1]+=dl;od[j+2]+=dl;
  }
  return o;
}

/* ---- Unschärfe als mittlere Kantenbreite (Marziliano 2002): an jedem kräftigen Übergang
   Papier ↔ Schrift von der steilsten Stelle aus nach beiden Seiten laufen, bis die Helligkeit
   nicht mehr steigt bzw. fällt. Scharfe Schrift: rund 2 Pixel, deutlich unscharf: ab SB_UNSCHARF –
   gemessen bei 150 dpi (A4 = 1754 Pixel hoch). Nur Kanten quer zur Laufrichtung zählen
   (schräg angeschnittene sähen breiter aus); die breitere Richtung gilt. null = kein Urteil. ---- */
var SB_UNSCHARF=8.2;   /* geeicht in scan-test/pruef-schaerfe.js (σ ≈ 2 px bei 150 dpi) */
function sbKantenbreite(img){
  var w=img.w,h=img.h,L=sbLum(img);
  /* je Richtung getrennt: Verwackeln macht die Kanten nur in einer Richtung breit – oder löscht sie ganz */
  var sum=0,n=0,erg=[],anzahl=[];
  function linie(get,len,quer){
    for(var x=2;x<len-2;x++){
      var g=get(x+1)-get(x-1),ga=g<0?-g:g;if(ga<24)continue;
      if(ga<Math.abs(get(x+2)-get(x))||ga<Math.abs(get(x)-get(x-2)))continue;
      if(Math.abs(quer(x))*1.5>ga)continue;
      /* laufen, solange es noch nennenswert steigt (8 % der steilsten Stelle) – nicht in Lichtverläufe hinein */
      var sg=g>0?1:-1,a=x,b=x,min=Math.max(0.5,ga*0.04);
      while(a>0&&x-a<20&&(get(a)-get(a-1))*sg>min)a--;
      while(b<len-1&&b-x<20&&(get(b+1)-get(b))*sg>min)b++;
      if(Math.abs(get(b)-get(a))<30)continue;
      sum+=b-a;n++;
    }
  }
  for(var y=2;y<h-2;y+=2)(function(y){linie(function(q){return L[y*w+q];},w,function(q){return L[(y+1)*w+q]-L[(y-1)*w+q];});})(y);
  erg.push(n>100?sum/n:null);anzahl.push(n);sum=0;n=0;
  for(var x=2;x<w-2;x+=2)(function(x){linie(function(q){return L[q*w+x];},h,function(q){return L[q*w+x+1]-L[q*w+x-1];});})(x);
  erg.push(n>100?sum/n:null);anzahl.push(n);
  if(erg[0]==null&&erg[1]==null)return null;
  /* eine Richtung fast ohne Kanten, die andere mit vielen: verwackelt */
  if((erg[0]==null||erg[1]==null)&&Math.max(anzahl[0],anzahl[1])>400)return 20;
  return Math.max(erg[0]||0,erg[1]||0);
}
/* ---- Licht auf dem erkannten Blatt (kleines Live-Bild, Ecken 0…1):
   papier = Helligkeit des Papiers (75. Perzentil), glanz = Anteil ausgebrannter, farbloser Stellen. ---- */
function sbLicht(img,ecken){
  var d=img.d,w=img.w,h=img.h,E=ecken.map(function(p){return [p[0]*w,p[1]*h];}),hs=new Uint32Array(256),n=0,aus=0;
  for(var a=1;a<40;a++)for(var b=1;b<40;b++){
    var u=a/40,v=b/40;
    var x=(1-u)*(1-v)*E[0][0]+u*(1-v)*E[1][0]+u*v*E[2][0]+(1-u)*v*E[3][0];
    var y=(1-u)*(1-v)*E[0][1]+u*(1-v)*E[1][1]+u*v*E[2][1]+(1-u)*v*E[3][1];
    var xi=Math.round(x),yi=Math.round(y);if(xi<0||yi<0||xi>=w||yi>=h)continue;
    var i=(yi*w+xi)*4,mx=Math.max(d[i],d[i+1],d[i+2]),mn=Math.min(d[i],d[i+1],d[i+2]);
    hs[(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2])|0]++;n++;
    if(mn>=248&&mx-mn<=10)aus++;
  }
  if(!n)return null;
  var p75=0,p50=0,acc=0;for(var k=0;k<256;k++){acc+=hs[k];if(!p50&&acc>=n*0.5)p50=k;if(acc>=n*0.75){p75=k;break;}}
  var glanz=aus/n;
  /* Spiegelung: ausgebrannte Flecken, während das übrige Papier (Median) sichtbar darunter liegt.
     Ist fast alles ausgebrannt, ist das Papier nur hell belichtet – für die Schrift unschädlich. */
  return {papier:p75,glanz:glanz,dunkel:p75<70,spiegelung:glanz>=0.004&&glanz<0.35&&p50<=240};
}
/* Helligkeit des ganzen Bildes (Mittel) – „zu dunkel“, auch wenn kein Blatt erkannt ist */
function sbMittelhell(img){var d=img.d,s=0,n=0;for(var i=0;i<d.length;i+=16){s+=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];n++;}return n?s/n:0;}

/* Seitengröße in Punkt (1/72 Zoll): Hat die Seite A4- oder Scheckkarten-Format, gilt genau dieses
   Maß – sonst entstünde bei niedriger Kameraauflösung ein Mini-Blatt. Andere Formate: Pixel bei 200 dpi. */
function sbSeitenMass(w,h){
  var r=w/h,A4=[595.28,841.89],KARTE=[242.65,153.07];
  if(Math.abs(r-A4[0]/A4[1])<0.006)return A4;
  if(Math.abs(r-A4[1]/A4[0])<0.012)return [A4[1],A4[0]];
  if(Math.abs(r-KARTE[0]/KARTE[1])<0.012)return KARTE;
  if(Math.abs(r-KARTE[1]/KARTE[0])<0.006)return [KARTE[1],KARTE[0]];
  return [w*72/SCAN_DPI,h*72/SCAN_DPI];
}
/* ================= PDF schreiben =================
   Jede Seite ist ein JPEG-Bild (DCTDecode), Seitengröße aus den Pixeln bei 200 dpi.
   seiten: [{jpeg:Uint8Array, w, h}] → Uint8Array */
function sbPdf(seiten,titel){
  var teile=[],laenge=0,offs=[];
  function txt(s){var b=new Uint8Array(s.length);for(var i=0;i<s.length;i++)b[i]=s.charCodeAt(i)&255;return b;}
  function dazu(b){teile.push(b);laenge+=b.length;}
  function obj(nr,kopf,strom){
    offs[nr]=laenge;
    if(strom){dazu(txt(nr+" 0 obj\n"+kopf+"\nstream\n"));dazu(strom);dazu(txt("\nendstream\nendobj\n"));}
    else dazu(txt(nr+" 0 obj\n"+kopf+"\nendobj\n"));
  }
  /* Titel als UTF-16BE (Umlaute), hexadezimal */
  function hex16(s){var h="FEFF";for(var i=0;i<s.length;i++)h+=("0000"+s.charCodeAt(i).toString(16).toUpperCase()).slice(-4);return "<"+h+">";}
  dazu(txt("%PDF-1.4\n%âãÏÓ\n"));
  var n=seiten.length,kids=[];
  for(var i=0;i<n;i++)kids.push((4+i*3)+" 0 R");
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  obj(2,"<< /Type /Pages /Kids ["+kids.join(" ")+"] /Count "+n+" >>");
  var jetzt=new Date(),zs="D:"+jetzt.getUTCFullYear()+("0"+(jetzt.getUTCMonth()+1)).slice(-2)+("0"+jetzt.getUTCDate()).slice(-2)+
    ("0"+jetzt.getUTCHours()).slice(-2)+("0"+jetzt.getUTCMinutes()).slice(-2)+("0"+jetzt.getUTCSeconds()).slice(-2)+"Z";
  obj(3,"<< /Producer (All-Home) /CreationDate ("+zs+")"+(titel?" /Title "+hex16(String(titel).slice(0,120)):"")+" >>");
  seiten.forEach(function(s,k){
    var pg=4+k*3,inh=pg+1,bild=pg+2;
    var mass=sbSeitenMass(s.w,s.h),W=mass[0].toFixed(2),H=mass[1].toFixed(2);
    obj(pg,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+W+" "+H+"] /Resources << /XObject << /Im0 "+bild+" 0 R >> >> /Contents "+inh+" 0 R >>");
    var c=txt("q "+W+" 0 0 "+H+" 0 0 cm /Im0 Do Q");
    obj(inh,"<< /Length "+c.length+" >>",c);
    obj(bild,"<< /Type /XObject /Subtype /Image /Width "+s.w+" /Height "+s.h+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+s.jpeg.length+" >>",s.jpeg);
  });
  var anzahl=4+n*3,xref=laenge,z="xref\n0 "+anzahl+"\n0000000000 65535 f \n";
  for(var o=1;o<anzahl;o++)z+=("0000000000"+offs[o]).slice(-10)+" 00000 n \n";
  z+="trailer\n<< /Size "+anzahl+" /Root 1 0 R /Info 3 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  dazu(txt(z));
  var aus=new Uint8Array(laenge),pos=0;
  teile.forEach(function(b){aus.set(b,pos);pos+=b.length;});
  return aus;
}
/* Breite/Höhe aus einem JPEG lesen (SOF-Marker) – für fremde Fotos beim Anfügen */

/* ================= Scanner =================
   Eigene Ebene über der App (#scan), damit Kamera und Seiten ein Neuzeichnen der
   App überstehen. Die Adresse #/scan hält den Scanner offen – Zurück-Geste schließt
   ihn, die Seiten bleiben als Entwurf auf dem Gerät (IndexedDB), bis gespeichert
   oder verworfen wird. Ablauf: Kamera → Seiten → (Zuschneiden) → Speichern. */
var SCAN=null,SCAN_INAPP=false,SCAN_UHR=null,SCAN_SPEICHERN=null;
var SCAN_MAX_SEITEN=40,SCAN_KI_SEITEN=20;
var SCAN_OHNE_KI={personalausweis:1,reisepass:1,fuehrerschein:1};
var SCAN_FILTER=[["auto","Auto"],["original","Original"],["grau","Graustufen"],["sw","Schwarzweiß"]];

/* ---- Einstieg: Knöpfe setzen die Adresse, das Zeichnen öffnet die Ebene ---- */
function scanStart(z){
  var q=[];
  ["vertrag","art","med","person","doc","nk","stufe"].forEach(function(k){if(z&&z[k])q.push(k+"="+encodeURIComponent(z[k]));});
  SCAN_INAPP=true;
  location.hash="#/scan"+(q.length?"?"+q.join("&"):"");
}
function scanZiel(p){
  var z={vertrag:p.vertrag||null,art:p.art||null,med:p.med==="1",person:p.person||null,doc:p.doc||null,nk:p.nk||null,stufe:KI_STUFEN[p.stufe]?p.stufe:null};
  if(z.vertrag&&!vertragById(z.vertrag))z.vertrag=null;
  if(z.nk&&z.nk!=="neu"&&!nkById(z.nk))z.nk="neu";
  if(z.doc&&!DOCS.some(function(d){return d.id===z.doc;}))z.doc=null;
  return z;
}
function zielSchluessel(z){return [z.vertrag,z.art,z.med?1:0,z.person,z.doc,z.nk,z.stufe].join("|");}
/* Vorgabe für die KI: Ausweise erst einmal nicht */
function scanKiVorgabe(z){
  var c=z.vertrag?vertragById(z.vertrag):null,art=(c&&c.art)||z.art;
  return !SCAN_OHNE_KI[art];
}
function anfuegenDok(){return SCAN&&SCAN.ziel.doc?dokById(SCAN.ziel.doc):null;}
function istPdfDok(d){return d&&(d.mime_type==="application/pdf"||/\.pdf$/i.test(d.storage_path||""));}

/* Wird beim Zeichnen der Route #/scan aufgerufen – mehrfach harmlos */
function scannerZeigen(p){
  var z=scanZiel(p);
  if(SCAN&&SCAN.zielKey===zielSchluessel(z))return;
  if(SCAN)scannerAus();
  SCAN={ziel:z,zielKey:zielSchluessel(z),seiten:[],akt:0,modus:"start",auto:true,blitz:false,
        ki:scanKiVorgabe(z),format:scanFormatGemerkt(),person:z.person||"",filterRow:false};
  var ad=anfuegenDok();
  if(ad){SCAN.format=istPdfDok(ad)?"pdf":"jpg";SCAN.ki=false;}
  ebeneAnlegen();
  document.body.classList.add("scan-open");systemLeisten();
  entwurfLaden().then(function(e){
    if(!SCAN)return;
    if(e&&e.seiten&&e.seiten.length){SCAN.entwurf=e;scanModus("entwurf");}
    else scanModus("kamera");
  });
}
/* Ebene schließen, ohne etwas zu verwerfen (Entwurf bleibt) */
function scannerAus(){
  kameraAus();
  if(SCAN)SCAN.seiten.forEach(function(s){if(s.vUrl)URL.revokeObjectURL(s.vUrl);});
  SCAN=null;SCAN_BILD=null;
  var e=$("#scan");if(e)e.remove();
  document.body.classList.remove("scan-open");systemLeisten();
}
function scanZurueck(){
  if(SCAN_INAPP){SCAN_INAPP=false;history.back();}
  else location.replace(location.pathname+location.search+"#/start");
}
function scanFormatGemerkt(){try{return localStorage.getItem("ah_scan_format")==="jpg"?"jpg":"pdf";}catch(e){return "pdf";}}

/* ---- Ebene ---- */
function ebeneAnlegen(){
  var e=$("#scan");if(e)e.remove();
  e=document.createElement("div");e.id="scan";e.className="scan";
  e.setAttribute("role","dialog");e.setAttribute("aria-modal","true");e.setAttribute("aria-label",t("Scanner"));
  e.innerHTML=
    '<div class="sc-kam" id="scKam" hidden>'+
      '<video id="scVid" playsinline muted autoplay></video>'+
      '<canvas id="scOv" aria-hidden="true"></canvas>'+
      '<div class="sc-fx" id="scFx"></div>'+
      '<div class="sc-oben">'+
        '<button class="sc-rund" data-s="zu" aria-label="'+esc(t("Schließen"))+'">'+ic("x",22)+'</button>'+
        '<div class="sc-tipp" id="scTipp" role="status" aria-live="polite"></div>'+
        '<button class="sc-rund" id="scLinse" data-s="linse" hidden aria-label="'+esc(t("Objektiv wechseln"))+'">'+ic("swap",22)+'</button>'+
        '<button class="sc-rund" id="scBlitz" data-s="blitz" hidden aria-label="'+esc(t("Licht"))+'">'+ic("blitz",22)+'</button>'+
      '</div>'+
      '<div class="sc-unten">'+
        '<button class="sc-klein" data-s="galerie" aria-label="'+esc(t("Fotos wählen"))+'">'+ic("bild",24)+'<span>'+t("Fotos")+'</span></button>'+
        '<button class="sc-ausl" data-s="ausloesen" aria-label="'+esc(t("Aufnehmen"))+'"><svg viewBox="0 0 80 80" aria-hidden="true"><circle class="sc-ring" cx="40" cy="40" r="36"/><circle class="sc-fort" id="scFort" cx="40" cy="40" r="36"/></svg><span class="sc-knopf"></span></button>'+
        '<button class="sc-klein sc-stapel" data-s="seiten" id="scStapel" aria-label="'+esc(t("Seiten ansehen"))+'"></button>'+
      '</div>'+
      '<button class="sc-auto" data-s="auto" id="scAuto"></button>'+
    '</div>'+
    '<div class="sc-inhalt" id="scInhalt" hidden></div>'+
    '<input type="file" id="scGal" accept="image/*" multiple hidden>'+
    '<input type="file" id="scCam" accept="image/*" capture="environment" hidden>';
  document.body.appendChild(e);
  e.addEventListener("click",scanKlick);
  e.addEventListener("change",function(ev){
    var el=ev.target;
    if(el.id==="scGal"||el.id==="scCam"){var f=Array.prototype.slice.call(el.files||[]);el.value="";fotosDazu(f);}
    if(el.id==="scPerson"&&SCAN)SCAN.person=el.value;
  });
}
function scanModus(m){
  if(!SCAN)return;
  SCAN.modus=m;
  var kam=$("#scKam"),inh=$("#scInhalt");
  if(m==="kamera"&&appScannerNutzen()){appScannen();return;}
  if(m==="kamera"){
    inh.hidden=true;inh.innerHTML="";kam.hidden=false;
    stapelZeichnen();autoZeichnen();kameraAn();
    return;
  }
  kameraAus();kam.hidden=true;inh.hidden=false;
  if(m==="entwurf")inh.innerHTML=entwurfHtml();
  else if(m==="seiten")seitenZeichnen();
  else if(m==="zuschnitt")zuschnittZeichnen();
  else if(m==="speichern")inh.innerHTML=speichernHtml();
}

/* ================= Kamera ================= */
async function kameraAn(){
  if(!SCAN)return;
  var tipp=$("#scTipp");
  if(SCAN.stream){erkennenStarten();return;}
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){kameraFehlt("browser");return;}
  if(tipp)tipp.textContent=t("Kamera startet …");
  try{
    var gemerkt=kameraGemerkt(),stream;
    try{stream=await navigator.mediaDevices.getUserMedia(kameraWunsch(gemerkt));}
    catch(e1){if(!gemerkt)throw e1;kameraMerken(null);gemerkt=null;stream=await navigator.mediaDevices.getUserMedia(kameraWunsch(null));}
    if(!SCAN||SCAN.modus!=="kamera"){stream.getTracks().forEach(function(tr){tr.stop();});return;}
    /* Ohne eigene Wahl: läuft nicht die Hauptkamera, einmal umschalten (erst schließen – viele Handys
       öffnen keine zweite Kamera, solange die erste läuft) */
    SCAN.kameras=await rueckKameras();
    if(!gemerkt&&SCAN.kameras.length>1){
      var haupt=hauptKamera(SCAN.kameras),jetzt=kameraIdVon(stream);
      if(haupt&&jetzt&&haupt.deviceId!==jetzt){
        stream.getTracks().forEach(function(tr){tr.stop();});
        try{stream=await navigator.mediaDevices.getUserMedia(kameraWunsch(haupt.deviceId));}
        catch(e2){stream=await navigator.mediaDevices.getUserMedia(kameraWunsch(null));}
        if(!SCAN||SCAN.modus!=="kamera"){stream.getTracks().forEach(function(tr){tr.stop();});return;}
      }
    }
    SCAN.stream=stream;SCAN.kameraId=kameraIdVon(stream);
    var vid=$("#scVid");vid.srcObject=stream;
    try{await vid.play();}catch(e){}
    var tr=stream.getVideoTracks()[0];SCAN.track=tr;
    var caps={};try{caps=tr.getCapabilities?tr.getCapabilities():{};}catch(e){}
    if(caps.focusMode&&caps.focusMode.indexOf("continuous")>=0){try{await tr.applyConstraints({advanced:[{focusMode:"continuous"}]});}catch(e){}}
    var bl=$("#scBlitz");if(bl)bl.hidden=!caps.torch;
    /* voreingestellten Zoom über 1 zurücknehmen – sonst wirkt das Bild herangezoomt */
    try{var stl=tr.getSettings?tr.getSettings():{};if(caps.zoom&&stl.zoom>1)await tr.applyConstraints({advanced:[{zoom:Math.max(caps.zoom.min||1,1)}]});}catch(e){}
    var li=$("#scLinse");if(li)li.hidden=!(SCAN.kameras&&SCAN.kameras.length>1);
    SCAN.ic=null;try{if(window.ImageCapture)SCAN.ic=new ImageCapture(tr);}catch(e){}
    erkennenStarten();
  }catch(e){
    var n=e&&e.name;
    kameraFehlt(n==="NotAllowedError"||n==="SecurityError"?"verboten":(n==="NotFoundError"||n==="OverconstrainedError"?"keine":"belegt"));
  }
}
/* ---- Welche Rückkamera? Viele Handys haben mehrere (Haupt-, Ultraweitwinkel-, Teleobjektiv). Mit
   „Rückkamera“ allein wählt der Browser – manche nehmen das Teleobjektiv, das Bild wirkt dann stark
   herangezoomt; iPhones springen über die „Dual“-Kamera zwischen den Objektiven. Darum: die gemerkte
   Wahl, sonst die Hauptkamera (Android „camera2 0“, iPhone „Back Camera“ ohne Zusatz). ---- */
var SCAN_KAMERA_KEY="ah_scan_kamera";
function kameraGemerkt(){try{return localStorage.getItem(SCAN_KAMERA_KEY)||null;}catch(e){return null;}}
function kameraMerken(id){try{if(id)localStorage.setItem(SCAN_KAMERA_KEY,id);else localStorage.removeItem(SCAN_KAMERA_KEY);}catch(e){}}
/* Vorschau in 4:3. Das Foto selbst kommt bei Android über ImageCapture in voller Sensorauflösung –
   ohne ImageCapture (iPhone) ist das Videobild das Foto, dann höher anfragen. */
function kameraWunsch(id){
  var v={width:{ideal:window.ImageCapture?1920:3840},height:{ideal:window.ImageCapture?1440:2880}};
  if(id)v.deviceId={exact:id};else v.facingMode={ideal:"environment"};
  return {audio:false,video:v};
}
function kameraIdVon(stream){try{return stream.getVideoTracks()[0].getSettings().deviceId||null;}catch(e){return null;}}
async function rueckKameras(){
  var l=[];try{l=await navigator.mediaDevices.enumerateDevices();}catch(e){return [];}
  return (l||[]).filter(function(d){return d.kind==="videoinput"&&d.deviceId&&/back|rear|rück|rueck|hinten|environment|задн|тыл/i.test(d.label||"");});
}
/* Rang: kleiner = eher die Hauptkamera */
function kameraRang(d){
  var s=String(d.label||""),r=0,m=/camera2?\s*(\d+)/i.exec(s);
  if(/tele/i.test(s))r+=100;
  if(/ultra|weitwinkel|wide/i.test(s))r+=60;
  if(/dual|triple/i.test(s))r+=30;
  if(m)r+=Number(m[1]);
  return r;
}
function hauptKamera(liste){return liste.slice().sort(function(a,b){return kameraRang(a)-kameraRang(b);})[0]||null;}
/* Objektiv wechseln: der Reihe nach durch die Rückkameras, die Wahl gilt ab jetzt für jeden Scan */
async function kameraWechseln(){
  if(!SCAN||!SCAN.kameras||SCAN.kameras.length<2||SCAN.nimmt)return;
  var ids=SCAN.kameras.map(function(d){return d.deviceId;}),n=SCAN.kameras[(ids.indexOf(SCAN.kameraId)+1)%ids.length];
  kameraMerken(n.deviceId);
  kameraAus();await kameraAn();
  if(!SCAN)return;
  toast(tf("Objektiv {0} von {1}",ids.indexOf(SCAN.kameraId)+1,ids.length)+(n.label?" · "+n.label:""));
}
function kameraAus(){
  clearTimeout(SCAN_UHR);SCAN_UHR=null;
  if(!SCAN)return;
  if(SCAN.stream){SCAN.stream.getTracks().forEach(function(tr){try{tr.stop();}catch(e){}});}
  SCAN.stream=null;SCAN.track=null;SCAN.ic=null;SCAN.blitz=false;SCAN.quad=null;SCAN.sperre=null;
  var vid=$("#scVid");if(vid)vid.srcObject=null;
}
/* Ohne Live-Kamera: Kamera-App des Handys oder Fotos – danach dieselbe Bearbeitung.
   Je Ursache ein eigener Text mit dem nächsten Schritt; ist die Kamera nur belegt, gibt es „Erneut versuchen“. */
var KAMERA_FEHLER={
  verboten:["Die Kamera ist für All-Home gesperrt","Erlaube sie in den Browser-Einstellungen (Schloss-Symbol neben der Adresse) und lade die Seite neu. Bis dahin geht es mit der Kamera-App oder vorhandenen Fotos."],
  keine:["Keine Kamera gefunden","Fotografiere mit der Kamera-App eines anderen Geräts oder wähle vorhandene Fotos – zugeschnitten und aufbereitet wird hier."],
  belegt:["Die Kamera startet nicht","Vielleicht nutzt gerade eine andere App die Kamera. Schließe sie und versuche es noch einmal – oder nimm die Kamera-App."],
  browser:["Dieser Browser gibt die Kamera nicht frei","Mit der Kamera-App oder vorhandenen Fotos geht es trotzdem – zugeschnitten und aufbereitet wird hier."]
};
function kameraFehlt(grund){
  kameraAus();
  var kam=$("#scKam"),inh=$("#scInhalt");if(!kam||!inh)return;
  kam.hidden=true;inh.hidden=false;SCAN.modus="ohnekamera";
  var f=KAMERA_FEHLER[grund]||KAMERA_FEHLER.belegt;
  inh.innerHTML='<div class="sc-leer">'+
    '<div class="sc-kopf"><button class="sc-rund" data-s="zu" aria-label="'+esc(t("Schließen"))+'">'+ic("x",22)+'</button><span></span><span></span></div>'+
    '<div class="sc-mitte"><div class="sc-symbol">'+ic("camera",34)+'</div><h2>'+esc(t(f[0]))+'</h2>'+
      '<p>'+esc(t(f[1]))+'</p>'+
      '<div class="sc-knoepfe">'+(grund==="belegt"?'<button class="btn lg" data-s="kamera-neu">'+ic("refresh")+' '+t("Erneut versuchen")+'</button>':"")+
      '<button class="btn lg'+(grund==="belegt"?" ghost":"")+'" data-s="kamapp">'+ic("camera")+' '+t("Kamera-App öffnen")+'</button>'+
      '<button class="btn lg ghost" data-s="galerie">'+ic("bild")+' '+t("Fotos wählen")+'</button>'+
      (SCAN.seiten.length?'<button class="btn lg ghost" data-s="seiten">'+tn(SCAN.seiten.length,"{0} Seite ansehen","{0} Seiten ansehen")+'</button>':"")+
    '</div></div></div>';
}

/* ---- Live-Erkennung: ~10× pro Sekunde auf einem 320-Pixel-Bild ---- */
var SCAN_KLEIN=null;
function erkennenStarten(){
  clearTimeout(SCAN_UHR);
  if(!SCAN)return;
  SCAN.verlauf=[];SCAN.stabil=null;SCAN.fehlt=0;SCAN.suchtSeit=Date.now();SCAN.wackler=[];SCAN.lage=null;
  tippSetzen();
  SCAN_UHR=setTimeout(erkennenSchritt,120);
}
function kleinLeinwand(){
  if(!SCAN_KLEIN){var c=document.createElement("canvas");SCAN_KLEIN={c:c,x:c.getContext("2d",{willReadFrequently:true})};}
  return SCAN_KLEIN;
}
/* Bildquelle (Video, Bild, Leinwand) verkleinert als Puffer für den Bildkern */
function puffer(quelle,qw,qh,lang){
  var s=Math.min(1,lang/Math.max(qw,qh)),w=Math.max(1,Math.round(qw*s)),h=Math.max(1,Math.round(qh*s)),k=kleinLeinwand();
  k.c.width=w;k.c.height=h;k.x.imageSmoothingEnabled=true;k.x.imageSmoothingQuality="high";
  k.x.drawImage(quelle,0,0,w,h);
  var id=k.x.getImageData(0,0,w,h);
  return {w:w,h:h,d:id.data};
}
function eckenAbstand(a,b){var m=0;for(var i=0;i<4;i++)m=Math.max(m,Math.abs(a[i][0]-b[i][0]),Math.abs(a[i][1]-b[i][1]));return m;}
function erkennenSchritt(){
  SCAN_UHR=null;
  if(!SCAN||SCAN.modus!=="kamera")return;
  var vid=$("#scVid");
  if(!vid||!vid.videoWidth){SCAN_UHR=setTimeout(erkennenSchritt,200);return;}
  var jetzt=Date.now(),r=null,p=null;
  try{p=puffer(vid,vid.videoWidth,vid.videoHeight,320);r=sbViereck(p);}catch(e){r=null;}
  /* geglättet: nahe am letzten Rahmen → mitteln, sonst springen */
  if(r&&r.guete>=0.3){
    SCAN.fehlt=0;
    if(SCAN.quad&&eckenAbstand(SCAN.quad,r.ecken)<0.05)
      SCAN.quad=SCAN.quad.map(function(q,i){return [q[0]*0.45+r.ecken[i][0]*0.55,q[1]*0.45+r.ecken[i][1]*0.55];});
    else SCAN.quad=r.ecken;
    SCAN.guete=r.guete;
    if(!SCAN.stabil||eckenAbstand(SCAN.stabil.ecken,SCAN.quad)>0.015){
      if(SCAN.stabil)SCAN.wackler.push(jetzt);
      SCAN.stabil={ecken:SCAN.quad,seit:jetzt};
    }
  }else{
    SCAN.fehlt++;SCAN.aussetzer=(SCAN.aussetzer||0)+1;
    if(SCAN.fehlt>=3){SCAN.quad=null;SCAN.stabil=null;}
  }
  /* Nach einer Aufnahme erst wieder, wenn umgeblättert wurde: das Blatt war eine halbe
     Sekunde aus dem Bild, liegt deutlich anders oder eine Hand ging durchs Bild.
     Den Inhalt zu vergleichen taugt nicht – Seiten desselben Absenders sehen sich zu
     ähnlich, und schon leichtes Wackeln verändert den Vergleich stärker (gemessen). */
  if(SCAN.sperre&&p){
    var sp=SCAN.sperre;
    if(!r||r.guete<0.3){if(++sp.weg>=5)scanFrei();}
    else{
      sp.weg=0;
      var bewegt=sp.quad&&eckenAbstand(sp.quad,SCAN.quad)>0.06;
      var unruhe=bildUnterschied(daumen(p),sp.daumen)>22;
      if(bewegt||unruhe||!sp.quad)scanFrei();
    }
  }
  /* Licht und Lage: für den Hinweis oben und ob der Auslöser warten soll */
  SCAN.hell=p?sbMittelhell(p):128;SCAN.licht=null;
  if(SCAN.quad&&p){try{SCAN.licht=sbLicht(p,SCAN.quad);}catch(e){}}
  if(SCAN.quad)SCAN.suchtSeit=null;else if(!SCAN.suchtSeit)SCAN.suchtSeit=jetzt;
  SCAN.wackler=SCAN.wackler.filter(function(z){return jetzt-z<1500;});
  SCAN.lage=lageBewerten(p,jetzt);
  var fort=0;
  if(SCAN.auto&&SCAN.quad&&SCAN.stabil&&!SCAN.sperre&&!SCAN.nimmt&&sbFlaeche(SCAN.quad)>=0.12&&SCAN.guete>=0.45&&!SCAN.lage.sperrt)
    fort=Math.min(1,(jetzt-SCAN.stabil.seit)/(SCAN.lage.k==="spiegelung"?2600:(SCAN.lage.k==="klein"?1800:900)));   /* Spiegelung oder klein: länger warten – Zeit zum Kippen bzw. Näherkommen */
  overlayZeichnen(fort);
  tippSetzen();
  if(fort>=1){ausloesen(true);return;}
  SCAN_UHR=setTimeout(erkennenSchritt,90);
}
function scanFrei(){if(SCAN){SCAN.sperre=null;SCAN.stabil=null;}}
/* Wie liegt das Blatt? k = Hinweis, sperrt = Auto-Auslöser wartet. Reihenfolge = Vorrang. */
function lageBewerten(p,jetzt){
  if(!SCAN.stream)return {k:"start"};
  var q=SCAN.quad,l=SCAN.licht;
  if(!q){
    if(SCAN.hell<40)return {k:"dunkel"};
    if(SCAN.suchtSeit&&jetzt-SCAN.suchtSeit>4000)return {k:"untergrund"};
    return {k:"suche"};
  }
  if(l&&l.dunkel)return {k:"dunkel",sperrt:true};
  if(q.some(function(e){return e[0]<0.012||e[1]<0.012||e[0]>0.988||e[1]>0.988;}))return {k:"rand",sperrt:true};
  var sm=schraegMass(q,p?p.w:3,p?p.h:4);
  if(sm>1.8)return {k:"schraeg",sperrt:true};
  if(sbFlaeche(q)<0.2)return {k:"klein"};
  if(l&&l.spiegelung)return {k:"spiegelung"};
  if(sm>1.45)return {k:"schraeg"};
  if(SCAN.wackler.length>=3)return {k:"ruhig"};
  return {k:SCAN.auto?"gleich":"bereit"};
}
/* Perspektive: Verhältnis gegenüberliegender Kanten (1 = von oben fotografiert) */
function schraegMass(q,w,h){
  function l(a,b){return Math.hypot((q[a][0]-q[b][0])*w,(q[a][1]-q[b][1])*h);}
  var o=l(0,1),u=l(3,2),li=l(0,3),re=l(1,2);
  return Math.max(o/u,u/o,li/re,re/li);
}
/* 24×32-Graubild zum Vergleichen zweier Aufnahmen */
function daumen(p){
  var w=24,h=32,o=new Float32Array(w*h);
  for(var y=0;y<h;y++)for(var x=0;x<w;x++){
    var sx=Math.floor((x+0.5)*p.w/w),sy=Math.floor((y+0.5)*p.h/h),i=(sy*p.w+sx)*4;
    o[y*w+x]=0.299*p.d[i]+0.587*p.d[i+1]+0.114*p.d[i+2];
  }
  return o;
}
function bildUnterschied(a,b){var s=0;for(var i=0;i<a.length;i++)s+=Math.abs(a[i]-b[i]);return s/a.length;}
function videoRechteck(){
  var vid=$("#scVid"),cw=vid.clientWidth,ch=vid.clientHeight,vw=vid.videoWidth||1,vh=vid.videoHeight||1;
  var s=Math.min(cw/vw,ch/vh);return {x:(cw-vw*s)/2,y:(ch-vh*s)/2,w:vw*s,h:vh*s,cw:cw,ch:ch};
}
function overlayZeichnen(fort){
  var cv=$("#scOv"),vid=$("#scVid");if(!cv||!vid)return;
  var R=videoRechteck(),dpr=window.devicePixelRatio||1;
  if(cv.width!==Math.round(R.cw*dpr)||cv.height!==Math.round(R.ch*dpr)){cv.width=Math.round(R.cw*dpr);cv.height=Math.round(R.ch*dpr);}
  var x=cv.getContext("2d");x.setTransform(dpr,0,0,dpr,0,0);x.clearRect(0,0,R.cw,R.ch);
  var ring=$("#scFort");if(ring)ring.style.strokeDashoffset=String(226.2*(1-(fort||0)));
  if(!SCAN||!SCAN.quad)return;
  var P=SCAN.quad.map(function(q){return [R.x+q[0]*R.w,R.y+q[1]*R.h];});
  x.beginPath();x.moveTo(P[0][0],P[0][1]);for(var i=1;i<4;i++)x.lineTo(P[i][0],P[i][1]);x.closePath();
  /* blau = bereit, bernstein = Auslöser wartet (zu dunkel, Rand, zu schräg), weiß = schon aufgenommen */
  var warte=SCAN.lage&&SCAN.lage.sperrt;
  x.fillStyle=SCAN.sperre?"rgba(255,255,255,.10)":(warte?"rgba(232,147,12,.18)":"rgba(79,140,255,.20)");x.fill();
  x.lineWidth=3;x.lineJoin="round";x.strokeStyle=SCAN.sperre?"rgba(255,255,255,.7)":(warte?"#e8930c":"#4f8cff");x.stroke();
  P.forEach(function(p){x.beginPath();x.arc(p[0],p[1],5,0,7);x.fillStyle="#fff";x.fill();});
}
/* Hinweis oben im Sucher. Neue Hinweise erst nach drei gleichen Bildern – sonst flackert er. */
var TIPPS={
  start:"Kamera startet …",
  suche:"Dokument ins Bild halten",
  untergrund:"Kein Rand zu sehen – Blatt auf dunklen Untergrund legen",
  dunkel:"Zu dunkel – mehr Licht",
  rand:"Ganzes Blatt ins Bild – etwas weiter weg",
  schraeg:"Gerader von oben halten",
  klein:"Näher heran",
  spiegelung:"Spiegelung – Handy etwas neigen",
  ruhig:"Ruhig halten",
  gleich:"Nicht bewegen – nimmt gleich auf",
  bereit:"Erkannt – jetzt auslösen",
  nimmt:"Aufnahme …"
};
var TIPP_WARN={untergrund:1,dunkel:1,rand:1,schraeg:1,klein:1,spiegelung:1,ruhig:1,meldung:1};
function tippSetzen(){
  var e=$("#scTipp");if(!e||!SCAN)return;
  var k,txt;
  if(SCAN.nimmt)k="nimmt";
  else if(SCAN.meldung&&Date.now()<SCAN.meldung.bis)k="meldung";
  else if(SCAN.sperre)k="weiter";
  else k=(SCAN.lage&&SCAN.lage.k)||"start";
  if(SCAN.tippK!==k&&!{nimmt:1,meldung:1,weiter:1,start:1}[k]&&SCAN.tippK&&!{nimmt:1,meldung:1,weiter:1,start:1}[SCAN.tippK]){
    if(SCAN.tippNeu!==k){SCAN.tippNeu=k;SCAN.tippN=0;}
    if(++SCAN.tippN<3)k=SCAN.tippK;
  }
  SCAN.tippK=k;
  if(k==="meldung")txt=SCAN.meldung.txt;
  else if(k==="weiter")txt=SCAN.seiten.length?(SCAN.auto?tf("Seite {0} im Kasten – nächste Seite hinlegen",SCAN.seiten.length):tf("Seite {0} im Kasten",SCAN.seiten.length)):"";
  else if(k==="dunkel"&&SCAN.track&&!$("#scBlitz").hidden&&!SCAN.blitz)txt=t("Zu dunkel – Licht oben rechts einschalten");
  else txt=t(TIPPS[k]||TIPPS.suche);
  if(e.textContent!==txt)e.textContent=txt;
  e.classList.toggle("warn",!!TIPP_WARN[k]);
}
function autoZeichnen(){var a=$("#scAuto");if(!a||!SCAN)return;a.innerHTML=(SCAN.auto?t("Automatisch"):t("Manuell"));a.classList.toggle("an",!!SCAN.auto);a.setAttribute("aria-pressed",SCAN.auto?"true":"false");}
function stapelZeichnen(){
  var e=$("#scStapel");if(!e||!SCAN)return;
  var n=SCAN.seiten.length,letzte=n?SCAN.seiten[n-1]:null;
  e.hidden=!n;
  if(!n){e.innerHTML="";return;}
  e.innerHTML='<span class="sc-daumen">'+(letzte&&letzte.vUrl?'<img src="'+letzte.vUrl+'" alt="">':"")+'</span><span class="sc-zahl">'+n+'</span>';
  if(letzte&&!letzte.vUrl)seiteVorschau(letzte).then(function(){if(SCAN&&SCAN.modus==="kamera")stapelZeichnen();});
}

/* ---- Aufnehmen ---- */
async function ausloesen(auto){
  if(!SCAN||SCAN.nimmt||SCAN.modus!=="kamera")return;
  if(SCAN.seiten.length>=SCAN_MAX_SEITEN){toast(tf("Höchstens {0} Seiten je Dokument.",SCAN_MAX_SEITEN),true);return;}
  var vid=$("#scVid");if(!vid||!vid.videoWidth)return;
  SCAN.nimmt=true;clearTimeout(SCAN_UHR);tippSetzen();
  var fx=$("#scFx");if(fx){fx.classList.remove("an");void fx.offsetWidth;fx.classList.add("an");}
  try{if(navigator.vibrate)navigator.vibrate(25);}catch(e){}
  var quadVideo=SCAN.quad?SCAN.quad.map(function(q){return q.slice();}):null;
  var vorher=puffer(vid,vid.videoWidth,vid.videoHeight,320),dm=daumen(vorher);
  try{
    var bild=await fotoMachen(vid,dm);
    var seite=await seiteAusBild(bild.quelle,bild.w,bild.h,quadVideo&&Math.abs(bild.w/bild.h-vid.videoWidth/vid.videoHeight)<0.02?quadVideo:null);
    SCAN.sperre={quad:quadVideo,daumen:dm,weg:0};SCAN.stabil=null;
    entwurfMerken();
    if(SCAN.ersetzt){SCAN.ersetzt=false;SCAN.nimmt=false;scanModus("seiten");return;}
    var nr=SCAN.seiten.indexOf(seite)+1;
    if(seite.unscharf&&auto&&!seite.wiederholt){
      /* unscharf: gleich noch einmal – die nächste ruhige Aufnahme ersetzt diese Seite (nur einmal) */
      SCAN.ersetzen=seite.id;SCAN.stillErsetzen=true;SCAN.sperre=null;
      SCAN.meldung={txt:tf("Seite {0} wirkt unscharf – ruhig halten, sie wird neu aufgenommen",nr),bis:Date.now()+2600};
    }else if(seite.unscharf){
      SCAN.meldung={txt:tf("Seite {0} wirkt unscharf – unter „Seiten“ neu aufnehmen",nr),bis:Date.now()+3500};
    }
    stapelZeichnen();
  }catch(e){toast(t("Aufnahme fehlgeschlagen")+": "+errMsg(e),true);}
  finally{
    if(SCAN){SCAN.nimmt=false;if(SCAN.modus==="kamera"){tippSetzen();SCAN_UHR=setTimeout(erkennenSchritt,150);}}
  }
}
/* Foto in voller Auflösung (ImageCapture), sonst das Videobild. Manche Android-Geräte
   liefern das Foto in Sensorlage (quer) – dann drehen, und zwar in die Richtung,
   in der es dem Videobild am ähnlichsten sieht. */
async function fotoMachen(vid,dmVideo){
  var vw=vid.videoWidth,vh=vid.videoHeight;
  if(SCAN.ic&&SCAN.ic.takePhoto){
    try{
      var blob=await mitZeitlimit(SCAN.ic.takePhoto(),3500);
      var img=await bildLaden(blob),w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
      if(w&&h){
        if((w>h)!==(vw>vh)){
          var best=null;
          [1,3].forEach(function(q){
            var c=gedreht(img,w,h,q,640),p=puffer(c,c.width,c.height,320),u=bildUnterschied(daumen(p),dmVideo);
            if(!best||u<best.u)best={u:u,q:q};
          });
          var voll=gedreht(img,w,h,best.q,4032);
          return {quelle:voll,w:voll.width,h:voll.height};
        }
        return {quelle:img,w:w,h:h};
      }
    }catch(e){/* Rückfall aufs Videobild */}
  }
  var c=document.createElement("canvas");c.width=vw;c.height=vh;c.getContext("2d").drawImage(vid,0,0,vw,vh);
  return {quelle:c,w:vw,h:vh};
}
function mitZeitlimit(pr,ms){return new Promise(function(ok,nein){var u=setTimeout(function(){nein(new Error("timeout"));},ms);pr.then(function(v){clearTimeout(u);ok(v);},function(e){clearTimeout(u);nein(e);});});}
function gedreht(quelle,w,h,q,maxLang){
  var s=Math.min(1,maxLang/Math.max(w,h)),sw=Math.round(w*s),sh=Math.round(h*s);
  var c=document.createElement("canvas");c.width=q%2?sh:sw;c.height=q%2?sw:sh;
  var x=c.getContext("2d");x.translate(c.width/2,c.height/2);x.rotate(q*Math.PI/2);x.drawImage(quelle,-sw/2,-sh/2,sw,sh);
  return c;
}
function bildLaden(blob){
  return new Promise(function(ok,nein){
    var u=URL.createObjectURL(blob),img=new Image();
    img.onload=function(){URL.revokeObjectURL(u);ok(img);};
    img.onerror=function(){URL.revokeObjectURL(u);nein(new Error(t("Bildformat wird nicht unterstützt. Bitte JPG, PNG oder PDF.")));};
    img.src=u;
  });
}
function leinwandBlob(c,typ,q){return new Promise(function(ok,nein){c.toBlob(function(b){b?ok(b):nein(new Error(t("Bild konnte nicht verarbeitet werden.")));},typ||"image/jpeg",q||0.9);});}

/* Aus einem Bild eine Seite machen: Original (≤ 3264 px) aufheben, Ecken suchen und schärfen */
async function seiteAusBild(quelle,w,h,eckenHinweis,fertig){
  var s=Math.min(1,3264/Math.max(w,h)),ow=Math.round(w*s),oh=Math.round(h*s);
  var c=document.createElement("canvas");c.width=ow;c.height=oh;
  var x=c.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(quelle,0,0,ow,oh);
  var blob=await leinwandBlob(c,"image/jpeg",0.9);
  /* fertig = schon zugeschnitten (Googles Scanner): ganze Fläche, kein eigener Filter */
  var ecken=null,klein=fertig?null:puffer(c,ow,oh,400),r=fertig?null:sbViereck(klein);
  if(fertig)ecken=[[0,0],[1,0],[1,1],[0,1]];
  else if(r&&r.guete>=0.25)ecken=r.ecken;
  else if(eckenHinweis)ecken=eckenHinweis;
  if(ecken&&!fertig){try{ecken=sbVerfeinern(puffer(c,ow,oh,1400),ecken);}catch(e){}}
  else ecken=[[0.02,0.02],[0.98,0.02],[0.98,0.98],[0.02,0.98]];
  var seite={id:"s"+Date.now()+Math.random().toString(36).slice(2,6),blob:blob,w:ow,h:oh,ecken:ecken,dreh:0,
             filter:fertig?"original":(SCAN.filterStd||"auto"),erkannt:!!(r||eckenHinweis||fertig),unscharf:fertig?null:seiteUnscharf(c,ecken)};
  /* „Neu aufnehmen“: die neue Aufnahme tritt an die Stelle der alten. Still = Wiederholung wegen
     Unschärfe im Sucher, ohne in die Seitenansicht zu springen. */
  var alt=SCAN.ersetzen?SCAN.seiten.map(function(p){return p.id;}).indexOf(SCAN.ersetzen):-1;
  if(alt>=0){var weg=SCAN.seiten[alt];if(weg.vUrl)URL.revokeObjectURL(weg.vUrl);SCAN.seiten[alt]=seite;SCAN.akt=alt;
    if(SCAN.stillErsetzen)seite.wiederholt=true;else SCAN.ersetzt=true;}
  else SCAN.seiten.push(seite);
  SCAN.ersetzen=null;SCAN.stillErsetzen=false;
  return seite;
}
/* Unschärfe der Aufnahme: Mittelstück des Blatts, auf 150 dpi gerechnet (A4 = 1754 Pixel hoch),
   Kantenbreite gegen die geeichte Grenze. null = kein Urteil (zu wenig Schrift). */
function seiteUnscharf(c,ecken){
  try{
    var E=ecken.map(function(p){return [p[0]*c.width,p[1]*c.height];});
    var lang=Math.max(Math.hypot(E[3][0]-E[0][0],E[3][1]-E[0][1]),Math.hypot(E[2][0]-E[1][0],E[2][1]-E[1][1]),
                      Math.hypot(E[1][0]-E[0][0],E[1][1]-E[0][1]),Math.hypot(E[2][0]-E[3][0],E[2][1]-E[3][1]));
    if(lang<200)return null;
    var fs=1754/lang,f=Math.min(1,fs),mx=(E[0][0]+E[1][0]+E[2][0]+E[3][0])/4,my=(E[0][1]+E[1][1]+E[2][1]+E[3][1])/4;
    var sw=Math.min(c.width,620/f),sh=Math.min(c.height,700/f),sx=Math.max(0,Math.min(c.width-sw,mx-sw/2)),sy=Math.max(0,Math.min(c.height-sh,my-sh/2));
    var k=document.createElement("canvas");k.width=Math.round(sw*f);k.height=Math.round(sh*f);
    var kx=k.getContext("2d",{willReadFrequently:true});kx.imageSmoothingQuality="high";kx.drawImage(c,sx,sy,sw,sh,0,0,k.width,k.height);
    var b=sbKantenbreite({w:k.width,h:k.height,d:kx.getImageData(0,0,k.width,k.height).data});
    if(b==null)return null;
    return b*(fs/f)>=SB_UNSCHARF;   /* Foto kleiner als 150 dpi: es wird beim Speichern hochgerechnet – Breite mitwachsen lassen */
  }catch(e){return null;}
}
async function fotosDazu(dateien){
  if(!SCAN||!dateien.length)return;
  var platz=SCAN_MAX_SEITEN-SCAN.seiten.length;
  if(dateien.length>platz){toast(tf("Höchstens {0} Seiten je Dokument.",SCAN_MAX_SEITEN),true);dateien=dateien.slice(0,Math.max(0,platz));}
  arbeitZeigen(t("Fotos werden vorbereitet …"));
  var fehler=0;
  for(var i=0;i<dateien.length;i++){
    arbeitZeigen(dateien.length>1?tf("Foto {0} von {1} wird vorbereitet …",i+1,dateien.length):t("Foto wird vorbereitet …"));
    try{var img=await bildLaden(dateien[i]);await seiteAusBild(img,img.naturalWidth,img.naturalHeight,null);}
    catch(e){fehler++;}
  }
  if(!SCAN)return;
  if(fehler)toast(tn(fehler,"{0} Datei ist kein lesbares Foto.","{0} Dateien sind keine lesbaren Fotos."),true);
  entwurfMerken();
  if(SCAN.seiten.length){if(SCAN.ersetzt)SCAN.ersetzt=false;else SCAN.akt=SCAN.seiten.length-1;scanModus("seiten");}
  else if(SCAN.modus==="arbeit")scanModus("kamera");
}
function arbeitZeigen(txt){
  if(!SCAN)return;
  kameraAus();$("#scKam").hidden=true;
  var inh=$("#scInhalt");inh.hidden=false;SCAN.modus="arbeit";
  inh.innerHTML='<div class="sc-arbeit"><span class="spin"></span><p id="scArbeit">'+esc(txt)+'</p></div>';
}

/* ================= Seiten ================= */
/* Vorschau einer Seite: entzerrt, gefiltert, gedreht – rund 1000 Pixel lang */
var VORSCHAU_LAEUFT={},VORSCHAU_KETTE=Promise.resolve();
async function seiteVorschau(s){
  var key=s.ecken.map(function(p){return p[0].toFixed(4)+","+p[1].toFixed(4);}).join(";")+"|"+s.dreh+"|"+s.filter;
  if(s.vKey===key&&s.vUrl)return s.vUrl;
  if(VORSCHAU_LAEUFT[s.id+key])return VORSCHAU_LAEUFT[s.id+key];
  var pr=VORSCHAU_KETTE.then(async function(){
    if(s.vKey===key&&s.vUrl)return s.vUrl;
    var c=await seiteRechnen(s,1000);
    var b=await leinwandBlob(c,"image/jpeg",0.85);
    if(s.vUrl)URL.revokeObjectURL(s.vUrl);
    s.vUrl=URL.createObjectURL(b);s.vKey=key;s.vw=c.width;s.vh=c.height;
    return s.vUrl;
  });
  VORSCHAU_KETTE=pr.catch(function(){});
  VORSCHAU_LAEUFT[s.id+key]=pr;
  try{return await pr;}finally{delete VORSCHAU_LAEUFT[s.id+key];}
}
/* Seite rechnen; lang = längste Seite des Ergebnisses (höchstens 200 dpi A4) */
/* Nur EIN dekodiertes Original im Speicher (ein 8-MP-Foto belegt rund 32 MB) */
var SCAN_BILD=null;
async function seiteBild(s){
  if(SCAN_BILD&&SCAN_BILD.id===s.id&&SCAN_BILD.blob===s.blob)return SCAN_BILD.img;
  SCAN_BILD=null;
  var img=await bildLaden(s.blob);SCAN_BILD={id:s.id,blob:s.blob,img:img};
  return img;
}
async function seiteRechnen(s,lang){
  var img=await seiteBild(s);
  var E=s.ecken.map(function(p){return [p[0]*s.w,p[1]*s.h];});
  var ziel=sbZielgroesse(E,s.w,s.h),f=Math.min(1,lang/Math.max(ziel.w,ziel.h));
  var ow=Math.max(8,Math.round(ziel.w*f)),oh=Math.max(8,Math.round(ziel.h*f));
  /* Quelle nur so groß wie nötig dekodieren */
  var g=Math.min(1,f*1.5),cw=Math.round(s.w*g),ch=Math.round(s.h*g);
  var c=document.createElement("canvas");c.width=cw;c.height=ch;
  var x=c.getContext("2d",{willReadFrequently:true});x.imageSmoothingQuality="high";x.drawImage(img,0,0,cw,ch);
  var quelle={w:cw,h:ch,d:x.getImageData(0,0,cw,ch).data};
  /* minimal nach innen, damit kein Tischrand-Streifen bleibt */
  var Eg=eckenEinruecken(E.map(function(p){return [p[0]*g,p[1]*g];}),0.004);
  var aus=sbDrehen(sbFilter(sbEntzerren(quelle,Eg,ow,oh),s.filter),s.dreh);
  var o=document.createElement("canvas");o.width=aus.w;o.height=aus.h;
  o.getContext("2d").putImageData(new ImageData(aus.d,aus.w,aus.h),0,0);
  return o;
}
function eckenEinruecken(E,anteil){
  var mx=(E[0][0]+E[1][0]+E[2][0]+E[3][0])/4,my=(E[0][1]+E[1][1]+E[2][1]+E[3][1])/4;
  return E.map(function(p){return [p[0]+(mx-p[0])*anteil*2,p[1]+(my-p[1])*anteil*2];});
}
function seitenZeichnen(){
  if(!SCAN)return;
  var inh=$("#scInhalt"),n=SCAN.seiten.length;
  if(!n){scanModus("kamera");return;}
  if(SCAN.akt>=n)SCAN.akt=n-1;
  var s=SCAN.seiten[SCAN.akt],ad=anfuegenDok();
  inh.innerHTML='<div class="sc-seiten">'+
    '<div class="sc-kopf">'+
      '<button class="sc-rund" data-s="zu" aria-label="'+esc(t("Schließen"))+'">'+ic("x",22)+'</button>'+
      '<span class="sc-titel">'+tf("Seite {0} von {1}",SCAN.akt+1,n)+'</span>'+
      '<button class="sc-rund" data-s="kamera" aria-label="'+esc(t("Seite hinzufügen"))+'">'+ic("plus",22)+'</button>'+
    '</div>'+
    '<div class="sc-buehne" id="scBuehne">'+
      (n>1?'<button class="sc-pfeil l" data-s="vor" aria-label="'+esc(t("Vorherige Seite"))+'"'+(SCAN.akt?"":" disabled")+'>'+ic("left",22)+'</button>':"")+
      '<img id="scGross" alt="'+esc(tf("Seite {0}",SCAN.akt+1))+'"'+(s.vUrl&&s.vKey?' src="'+s.vUrl+'"':"")+'>'+
      '<span class="spin sc-lade" id="scLade"></span>'+
      (n>1?'<button class="sc-pfeil r" data-s="nach" aria-label="'+esc(t("Nächste Seite"))+'"'+(SCAN.akt<n-1?"":" disabled")+'>'+ic("right",22)+'</button>':"")+
      (!s.erkannt?'<div class="sc-hinweis">'+t("Kein Rand erkannt – unter „Zuschneiden“ die Ecken setzen.")+'</div>':
        (s.unscharf?'<div class="sc-hinweis">'+t("Diese Seite wirkt unscharf – „Neu aufnehmen“ hilft.")+'</div>':""))+
    '</div>'+
    (SCAN.filterRow?'<div class="sc-filter">'+SCAN_FILTER.map(function(f){
        return '<button class="sc-chip'+(s.filter===f[0]?" an":"")+'" data-s="filter" data-f="'+f[0]+'">'+esc(t(f[1]))+'</button>';
      }).join("")+(n>1?'<button class="sc-chip alle" data-s="filter-alle">'+t("Für alle Seiten")+'</button>':"")+'</div>':"")+
    '<div class="sc-leiste" id="scLeiste">'+SCAN.seiten.map(function(p,i){
        return '<button class="sc-mini'+(i===SCAN.akt?" an":"")+'" data-s="waehle" data-i="'+i+'" aria-label="'+esc(tf("Seite {0}",i+1))+'">'+
          (p.vUrl?'<img src="'+p.vUrl+'" alt="">':'<span class="spin"></span>')+'<span class="sc-nr">'+(i+1)+'</span></button>';
      }).join("")+
      '<button class="sc-mini neu" data-s="kamera" aria-label="'+esc(t("Seite hinzufügen"))+'">'+ic("plus",22)+'</button>'+
    '</div>'+
    '<div class="sc-werkzeug">'+
      werkzeug("zuschnitt","crop",t("Zuschneiden"))+
      werkzeug("drehen","drehen",t("Drehen"))+
      werkzeug("filterrow","filter",t("Filter"),SCAN.filterRow)+
      werkzeug("nochmal","camera",t("Neu aufnehmen"))+
      werkzeug("loeschen","trash",t("Löschen"))+
    '</div>'+
    '<div class="sc-fuss"><button class="btn lg full" data-s="weiter">'+ic("check")+' '+
      (ad?tn(n,"{0} Seite anfügen","{0} Seiten anfügen"):t("Speichern"))+'</button></div>'+
  '</div>';
  /* Vorschauen nachladen: erst die aktuelle, dann die übrigen */
  seiteVorschau(s).then(function(u){var g=$("#scGross"),l=$("#scLade");if(g&&SCAN&&SCAN.seiten[SCAN.akt]===s){g.src=u;var mi=document.querySelector(".sc-mini[data-i=\""+SCAN.akt+"\"] img");if(mi)mi.src=u;}if(l)l.hidden=true;})
    .catch(function(e){toast(errMsg(e),true);});
  SCAN.seiten.forEach(function(p,i){
    if(p.vUrl)return;
    seiteVorschau(p).then(function(u){var m=document.querySelector('.sc-mini[data-i="'+i+'"]');if(m&&SCAN&&SCAN.seiten[i]===p)m.innerHTML='<img src="'+u+'" alt=""><span class="sc-nr">'+(i+1)+'</span>';}).catch(function(){});
  });
  wischenAn($("#scBuehne"));ziehenAn($("#scLeiste"));
}
function werkzeug(a,icon,label,an){
  return '<button class="sc-wz'+(an?" an":"")+'" data-s="'+a+'">'+ic(icon,22)+'<span>'+esc(label)+'</span></button>';
}
/* Wischen auf der großen Seite blättert */
function wischenAn(el){
  if(!el)return;var x0=null,y0=null;
  el.addEventListener("pointerdown",function(e){x0=e.clientX;y0=e.clientY;});
  el.addEventListener("pointerup",function(e){
    if(x0==null)return;var dx=e.clientX-x0,dy=e.clientY-y0;x0=null;
    if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5)seiteBlaettern(dx<0?1:-1);
  });
}
function seiteBlaettern(r){if(!SCAN)return;var n=SCAN.akt+r;if(n<0||n>=SCAN.seiten.length)return;SCAN.akt=n;seitenZeichnen();}
/* Reihenfolge: Miniatur lange drücken (oder mit der Maus ziehen) und verschieben */
function ziehenAn(leiste){
  if(!leiste)return;
  var zug=null;
  leiste.addEventListener("pointerdown",function(e){
    var m=e.target.closest(".sc-mini[data-i]");if(!m)return;
    var i=+m.getAttribute("data-i");
    zug={i:i,el:m,x0:e.clientX,y0:e.clientY,aktiv:false,id:e.pointerId,
         uhr:setTimeout(function(){if(zug&&!zug.aktiv)ziehenBeginnen();},e.pointerType==="mouse"?99999:280)};
  });
  function ziehenBeginnen(){
    zug.aktiv=true;zug.el.classList.add("zieht");
    try{leiste.setPointerCapture(zug.id);}catch(x){}
    try{if(navigator.vibrate)navigator.vibrate(15);}catch(x){}
  }
  leiste.addEventListener("pointermove",function(e){
    if(!zug)return;
    var dx=e.clientX-zug.x0;
    if(!zug.aktiv){
      if(Math.abs(e.clientY-zug.y0)>10||(e.pointerType!=="mouse"&&Math.abs(dx)>10)){clearTimeout(zug.uhr);zug=null;return;}  /* Wischen der Leiste */
      if(e.pointerType==="mouse"&&Math.abs(dx)>8)ziehenBeginnen();else return;
    }
    e.preventDefault();
    zug.el.style.transform="translateX("+dx+"px)";
    zug.ziel=zielIndex(e.clientX);
    leiste.querySelectorAll(".sc-mini[data-i]").forEach(function(m){m.classList.toggle("ziel",+m.getAttribute("data-i")===zug.ziel&&zug.ziel!==zug.i);});
  });
  function ende(){
    if(!zug)return;clearTimeout(zug.uhr);
    var z=zug;zug=null;
    if(!z.aktiv)return;
    leiste.__ziehen=Date.now();
    if(z.ziel!=null&&z.ziel!==z.i){
      var s=SCAN.seiten.splice(z.i,1)[0];SCAN.seiten.splice(z.ziel,0,s);SCAN.akt=z.ziel;entwurfMerken();
    }
    seitenZeichnen();
  }
  leiste.addEventListener("pointerup",ende);leiste.addEventListener("pointercancel",ende);
  function zielIndex(cx){
    var ms=leiste.querySelectorAll(".sc-mini[data-i]"),best=0,bd=1e9;
    ms.forEach(function(m){var r=m.getBoundingClientRect(),d=Math.abs(r.left+r.width/2-cx);if(d<bd){bd=d;best=+m.getAttribute("data-i");}});
    return best;
  }
}

/* ================= Zuschneiden ================= */
function zuschnittZeichnen(){
  var s=SCAN.seiten[SCAN.akt];if(!s){scanModus("seiten");return;}
  SCAN.zEcken=s.ecken.map(function(p){return p.slice();});
  if(SCAN.zUrl)URL.revokeObjectURL(SCAN.zUrl);
  SCAN.zUrl=URL.createObjectURL(s.blob);
  $("#scInhalt").innerHTML='<div class="sc-zuschnitt">'+
    '<div class="sc-kopf">'+
      '<button class="sc-rund" data-s="zs-ab" aria-label="'+esc(t("Abbrechen"))+'">'+ic("x",22)+'</button>'+
      '<span class="sc-titel">'+t("Zuschneiden")+'</span>'+
      '<button class="sc-rund an" data-s="zs-ok" aria-label="'+esc(t("Übernehmen"))+'">'+ic("check",22)+'</button>'+
    '</div>'+
    '<div class="sc-zfeld" id="scZFeld"><div class="sc-zbild" id="scZBild" style="aspect-ratio:'+s.w+'/'+s.h+'">'+
      '<img src="'+SCAN.zUrl+'" alt="" draggable="false">'+
      '<svg viewBox="0 0 '+s.w+' '+s.h+'" preserveAspectRatio="none" id="scZSvg"></svg>'+
    '</div><canvas class="sc-lupe" id="scLupe" width="240" height="240" hidden></canvas></div>'+
    '<div class="sc-werkzeug">'+
      werkzeug("zs-auto","sparkles",t("Automatisch"))+
      werkzeug("zs-ganz","rahmen",t("Ganzes Bild"))+
    '</div>'+
    '<p class="sc-klein-hinweis">'+t("Ecken oder Kanten ziehen – die Lupe zeigt die genaue Stelle.")+'</p>'+
  '</div>';
  zuschnittPassen();zuschnittSvg();zuschnittAn();
}
/* Bild so groß wie möglich ins Feld (Seitenverhältnis halten) */
function zuschnittPassen(){
  var f=$("#scZFeld"),b=$("#scZBild"),s=SCAN.seiten[SCAN.akt];if(!f||!b||!s)return;
  var fw=f.clientWidth-24,fh=f.clientHeight-24,sc=Math.min(fw/s.w,fh/s.h);
  b.style.width=Math.max(50,Math.floor(s.w*sc))+"px";b.style.height=Math.max(50,Math.floor(s.h*sc))+"px";
}
function zuschnittSvg(){
  var svg=$("#scZSvg"),s=SCAN.seiten[SCAN.akt];if(!svg||!s)return;
  var E=SCAN.zEcken.map(function(p){return [p[0]*s.w,p[1]*s.h];}),ok=sbKonvex(E);
  var b=$("#scZBild"),px=s.w/Math.max(1,b.clientWidth);   /* Bildpixel je Bildschirmpixel */
  var pts=E.map(function(p){return p[0].toFixed(1)+","+p[1].toFixed(1);}).join(" ");
  var h='<path fill="rgba(0,0,0,.45)" fill-rule="evenodd" d="M0 0H'+s.w+'V'+s.h+'H0Z M'+pts.replace(/ /g," L")+'Z"/>'+
    '<polygon points="'+pts+'" fill="none" stroke="'+(ok?"#4f8cff":"#ff5a4f")+'" stroke-width="'+(2.5*px)+'"/>';
  for(var i=0;i<4;i++){
    var q=E[(i+1)%4],m=[(E[i][0]+q[0])/2,(E[i][1]+q[1])/2];
    h+='<rect x="'+(m[0]-9*px)+'" y="'+(m[1]-9*px)+'" width="'+(18*px)+'" height="'+(18*px)+'" rx="'+(9*px)+'" fill="#fff" stroke="#4f8cff" stroke-width="'+(2*px)+'"/>';
  }
  E.forEach(function(p){h+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+(12*px)+'" fill="rgba(79,140,255,.25)" stroke="#fff" stroke-width="'+(3*px)+'"/>';});
  svg.innerHTML=h;
}
function zuschnittAn(){
  var b=$("#scZBild");if(!b)return;
  var greif=null;
  b.addEventListener("pointerdown",function(e){
    var s=SCAN.seiten[SCAN.akt],r=b.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    var E=SCAN.zEcken,best=null,bd=1e9,i;
    for(i=0;i<4;i++){var d=Math.hypot((E[i][0]-x)*r.width,(E[i][1]-y)*r.height);if(d<bd){bd=d;best={art:"ecke",i:i};}}
    for(i=0;i<4;i++){var q=E[(i+1)%4],mx=(E[i][0]+q[0])/2,my=(E[i][1]+q[1])/2,d2=Math.hypot((mx-x)*r.width,(my-y)*r.height);
      if(d2<bd){bd=d2;best={art:"kante",i:i};}}
    if(bd>44)return;
    e.preventDefault();greif=best;greif.x0=x;greif.y0=y;greif.start=E.map(function(p){return p.slice();});
    try{b.setPointerCapture(e.pointerId);}catch(x2){}
    lupe(e,s);
  });
  b.addEventListener("pointermove",function(e){
    if(!greif)return;e.preventDefault();
    var s=SCAN.seiten[SCAN.akt],r=b.getBoundingClientRect();
    var x=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y=Math.min(1,Math.max(0,(e.clientY-r.top)/r.height));
    if(greif.art==="ecke")SCAN.zEcken[greif.i]=[x,y];
    else{
      var a=greif.i,c=(greif.i+1)%4,dx=x-greif.x0,dy=y-greif.y0;
      [a,c].forEach(function(k){SCAN.zEcken[k]=[Math.min(1,Math.max(0,greif.start[k][0]+dx)),Math.min(1,Math.max(0,greif.start[k][1]+dy))];});
    }
    zuschnittSvg();lupe(e,s);
  });
  function los(){greif=null;var l=$("#scLupe");if(l)l.hidden=true;}
  b.addEventListener("pointerup",los);b.addEventListener("pointercancel",los);
}
/* Lupe: 3-fach vergrößert um den Finger, oben in der anderen Bildhälfte */
function lupe(e,s){
  var l=$("#scLupe"),b=$("#scZBild"),img=b&&b.querySelector("img");if(!l||!img)return;
  var r=b.getBoundingClientRect(),fx=(e.clientX-r.left)/r.width,fy=(e.clientY-r.top)/r.height;
  var x=l.getContext("2d"),n=240,zoom=3,qx=fx*s.w,qy=fy*s.h,qw=n/zoom*(s.w/r.width);
  l.hidden=false;
  var feld=$("#scZFeld").getBoundingClientRect();
  l.style.left=(e.clientX-feld.left<feld.width/2?feld.width-128:8)+"px";
  x.save();x.clearRect(0,0,n,n);x.beginPath();x.arc(n/2,n/2,n/2-2,0,7);x.clip();
  x.fillStyle="#111";x.fillRect(0,0,n,n);
  try{x.drawImage(img,qx-qw/2,qy-qw/2,qw,qw,0,0,n,n);}catch(x3){}
  x.strokeStyle="#4f8cff";x.lineWidth=2;x.beginPath();x.moveTo(n/2-16,n/2);x.lineTo(n/2+16,n/2);x.moveTo(n/2,n/2-16);x.lineTo(n/2,n/2+16);x.stroke();
  x.restore();
}
async function zuschnittAuto(){
  var s=SCAN.seiten[SCAN.akt];if(!s)return;
  try{
    var img=await seiteBild(s);
    var r=sbViereck(puffer(img,s.w,s.h,400));
    if(!r){toast(t("Kein Rand erkannt – bitte die Ecken von Hand setzen."),true);return;}
    SCAN.zEcken=sbVerfeinern(puffer(img,s.w,s.h,1400),r.ecken);zuschnittSvg();
  }catch(e){toast(errMsg(e),true);}
}

/* ================= Speichern ================= */
function speichernHtml(){
  var n=SCAN.seiten.length,ad=anfuegenDok(),c=SCAN.ziel.vertrag?vertragById(SCAN.ziel.vertrag):null;
  var nkZiel=SCAN.ziel.nk?(SCAN.ziel.nk==="neu"?null:nkById(SCAN.ziel.nk)):null;
  var wohin=SCAN.ziel.nk?(nkZiel?tf("Kommt zur Nebenkostenabrechnung {0}",nkLabel(nkZiel)):t("Wird als Nebenkostenabrechnung ausgelesen")):ad?tf("Wird an „{0}“ angefügt",docTitel(ad)):(c?tf("Wird {0} zugeordnet",c.anbieter||artInfo(c.art).label):(SCAN.ziel.med?t("Landet im Bereich Gesundheit"):t("All-Home liest aus und schlägt die Zuordnung vor.")));
  return '<div class="sc-blatt"><div class="sc-blatt-in">'+
    '<div class="sc-kopf hell"><button class="ibtn" data-s="seiten" aria-label="'+esc(t("Zurück"))+'">'+ic("links")+'</button>'+
      '<span class="sc-titel">'+(ad?t("Seiten anfügen"):t("Scan speichern"))+'</span><span></span></div>'+
    '<p class="hint" style="margin:0 0 16px">'+esc(wohin)+' · '+tn(n,"{0} Seite","{0} Seiten")+'</p>'+
    (ad?"":
      '<div class="fld"><span>'+t("Format")+'</span><div class="langrow">'+
        '<button class="lb'+(SCAN.format==="pdf"?" on":"")+'" data-s="format" data-v="pdf" aria-pressed="'+(SCAN.format==="pdf")+'">'+ic("doc")+' PDF</button>'+
        '<button class="lb'+(SCAN.format==="jpg"?" on":"")+'" data-s="format" data-v="jpg" aria-pressed="'+(SCAN.format==="jpg")+'">'+ic("bild")+' JPG</button>'+
      '</div><p class="hint" style="margin-top:8px">'+(SCAN.format==="pdf"?
        (n>1?t("Alle Seiten in einer PDF-Datei."):t("Eine PDF-Datei.")):
        (n>1?t("Ein Dokument mit einem Bild je Seite."):t("Ein Foto im JPG-Format.")))+'</p></div>')+
    (SCAN.ziel.med&&!ad&&PERSONS.length?'<label class="fld"><span>'+t("Patient")+'</span><select class="inp" id="scPerson">'+
      '<option value="">'+t("keine")+'</option>'+PERSONS.map(function(p){return '<option value="'+p.id+'"'+(SCAN.person===p.id?" selected":"")+'>'+esc(p.name)+'</option>';}).join("")+
    '</select></label>':"")+
    '<button class="sc-schalter" data-s="ki" role="switch" aria-checked="'+(SCAN.ki?"true":"false")+'">'+
      '<span class="sc-sw-txt"><b>'+(ad?t("Danach neu auslesen"):t("Mit KI auslesen"))+'</b><span>'+
        (ad?t("Die KI liest das ganze Dokument noch einmal und gleicht mit dem Vertrag ab."):
         (SCAN.ki?(SCAN.ziel.nk?t("Liest jede Position der Abrechnung aus und macht den Text durchsuchbar."):
                   SCAN.ziel.med?t("Erkennt Praxis, Datum und Betrag und macht den Text durchsuchbar."):
                   c?t("Gleicht Preise, Fristen und Nummern mit dem Vertrag ab und macht den Text durchsuchbar."):
                   t("Erkennt Anbieter, Beträge und Fristen und macht den Text durchsuchbar.")):
          t("Nur ablegen – Auslesen lässt sich später nachholen.")))+'</span></span>'+
      '<span class="sc-sw'+(SCAN.ki?" an":"")+'"></span></button>'+
    '<div class="factions"><button class="btn lg" data-s="ok">'+ic("check")+' '+(ad?t("Anfügen"):t("Speichern"))+'</button></div>'+
  '</div></div>';
}
function scanFehlerZeigen(txt){
  if(!SCAN||!$("#scInhalt")){toast(txt,true);return;}
  fehlerAngezeigt("Scanner",txt);
  var inh=$("#scInhalt");SCAN.modus="fehler";
  inh.innerHTML='<div class="sc-leer"><div class="sc-mitte">'+
    '<div class="sc-symbol">'+ic("alert",34)+'</div><h2>'+t("Das hat nicht geklappt")+'</h2><p>'+esc(txt)+'</p>'+
    '<p>'+t("Die Seiten bleiben als Entwurf auf diesem Gerät.")+'</p>'+
    '<div class="sc-knoepfe"><button class="btn lg" data-s="ok">'+ic("refresh")+' '+t("Erneut versuchen")+'</button>'+
    '<button class="btn lg ghost" data-s="seiten">'+t("Zurück zu den Seiten")+'</button></div></div></div>';
}
function arbeitText(txt){var e=$("#scArbeit");if(e)e.textContent=txt;}
function jetztName(){
  var d=new Date();function z(n){return String(n).padStart(2,"0");}
  return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate())+" "+z(d.getHours())+"-"+z(d.getMinutes());
}
/* Alle Seiten in voller Qualität: 200 dpi, JPEG; dazu je Seite ein kleines Bild für die KI */
async function seitenFertig(mitKi){
  var aus=[];
  for(var i=0;i<SCAN.seiten.length;i++){
    arbeitText(SCAN.seiten.length>1?tf("Seite {0} von {1} wird aufbereitet …",i+1,SCAN.seiten.length):t("Seite wird aufbereitet …"));
    await new Promise(function(r){setTimeout(r,16);});   /* Anzeige aktualisieren lassen */
    var s=SCAN.seiten[i],c=await seiteRechnen(s,SCAN_A4_LANG);
    var b=await leinwandBlob(c,"image/jpeg",s.filter==="original"?0.86:0.8);
    var ki=null;
    if(mitKi&&i<SCAN_KI_SEITEN){
      var f=Math.min(1,(kiStufeVon(SCAN.ziel)==="basic"?1568:2000)/Math.max(c.width,c.height)),k=document.createElement("canvas");
      k.width=Math.round(c.width*f);k.height=Math.round(c.height*f);
      var kx=k.getContext("2d");kx.imageSmoothingQuality="high";kx.drawImage(c,0,0,k.width,k.height);
      ki=new Uint8Array(await (await leinwandBlob(k,"image/jpeg",0.8)).arrayBuffer());
    }
    aus.push({jpeg:new Uint8Array(await b.arrayBuffer()),w:c.width,h:c.height,ki:ki});
    c.width=c.height=0;
  }
  return aus;
}
async function inhaltHash(bytes){
  try{var hb=await crypto.subtle.digest("SHA-256",bytes);
    return Array.prototype.map.call(new Uint8Array(hb),function(x){return x.toString(16).padStart(2,"0");}).join("");}catch(e){return null;}
}
async function scanSpeichern(){
  if(!SCAN||SCAN_SPEICHERN)return;
  if(!HH){toast(t("Kein Haushalt aktiv."),true);return;}
  if(!navigator.onLine){scanFehlerZeigen(t("Keine Internetverbindung. Speichern, sobald du wieder online bist."));return;}
  SCAN_SPEICHERN=true;
  /* Einstellungen jetzt festhalten – während des Hochladens kann sich die Ansicht ändern */
  var ziel=SCAN.ziel,ad=anfuegenDok(),opt={ki:SCAN.ki,format:SCAN.format,person:SCAN.person};
  arbeitZeigen(t("Seiten werden aufbereitet …"));
  try{
    var seiten=await seitenFertig(opt.ki);
    if(ad){await anfuegenAusfuehren(ad,seiten,opt);return;}
    var name="Scan "+jetztName(),basis=neuerPfad("scan");
    var pfade=[],mime,gesamt=0,hash=null;
    if(opt.format==="pdf"){
      var pdf=sbPdf(seiten,name);
      if(pdf.length>15*1024*1024)throw hinweisFehler(t("Das PDF wird größer als 15 MB – bitte auf mehrere Dokumente aufteilen."));
      arbeitText(t("Wird hochgeladen …"));
      var up=await hochladenMitWiederholung(basis+".pdf",pdf,"application/pdf");
      if(up.error)throw new Error(netzFehler(up.error));
      pfade.push(basis+".pdf");mime="application/pdf";gesamt=pdf.length;hash=await inhaltHash(pdf);name+=".pdf";
    }else{
      mime="image/jpeg";
      for(var i=0;i<seiten.length;i++){
        arbeitText(seiten.length>1?tf("Seite {0} von {1} wird hochgeladen …",i+1,seiten.length):t("Wird hochgeladen …"));
        var p=basis+(seiten.length>1?"_s"+(i+1):"")+".jpg";
        var u=await hochladenMitWiederholung(p,seiten[i].jpeg,mime);
        if(u.error){await dateienWeg(pfade);throw new Error(netzFehler(u.error));}
        pfade.push(p);gesamt+=seiten[i].jpeg.length;
      }
      hash=await inhaltHash(seiten[0].jpeg);name+=".jpg";
    }
    var reihe={household_id:HH.id,filename:name,storage_path:pfade[0],weitere_seiten:pfade.slice(1),seiten:seiten.length,
      mime_type:mime,size_bytes:gesamt,doc_type:"sonstiges",content_hash:hash,contract_id:ziel.vertrag||null,ohne_ki:!opt.ki};
    if(ziel.med){reihe.bereich="medizin";reihe.person_id=opt.person||null;reihe.med_typ="sonstiges";reihe.fachrichtung="sonstiges";}
    if(ziel.nk){
      var mv=nkMieteVertrag(ziel.nk!=="neu"?nkById(ziel.nk):null);
      reihe.doc_type="nebenkosten";reihe.nk_id=ziel.nk!=="neu"?ziel.nk:null;reihe.contract_id=ziel.vertrag||(mv?mv.id:null);reihe.ohne_ki=!opt.ki;
      var nz=ziel.nk!=="neu"?nkById(ziel.nk):null;
      reihe.titel=t("Nebenkostenabrechnung")+" "+(nz?nkLabel(nz):fmtDate(todayISO()));
    }
    var ins=await sb.from("documents").insert(reihe).select("*").single();
    if(ins.error){await dateienWeg(pfade);throw new Error(netzFehler(ins.error));}
    var dok=ins.data;
    if(ziel.art&&ARTEN[ziel.art])ZIEL_ART_DOK[dok.id]=ziel.art;
    await entwurfLoeschen();
    var kiBilder=seiten.map(function(s){return s.ki;}).filter(Boolean);
    /* Nebenkosten: statt der allgemeinen Auslesung die Abrechnung strukturiert lesen */
    if(ziel.nk){
      await ladeDaten();
      var nkId=ziel.nk!=="neu"?ziel.nk:null;
      SCAN_SPEICHERN=null;scannerAus();SCAN_INAPP=false;
      if(opt.ki)volltextHolen(dok.id,seiten.map(function(x){return x.jpeg;}),"",1);
      nkNach("#/nebenkosten"+(nkId?"?id="+nkId:""),function(){
        if(opt.ki)nkAuslesen([dok.id],nkId,kiBilder);else nkFormular(nkId,null,[dok.id]);
      });
      return;
    }
    if(opt.ki){
      arbeitText(t("All-Home liest das Dokument … (10–30 Sek.)"));
      var ergebnis=await kiAuslesen(dok,{bilder:kiBilder},ziel.med,false,ziel.stufe);
      if(ergebnis==="ok")volltextHolen(dok.id,seiten.map(function(x){return x.jpeg;}),"",1);
    }
    await ladeDaten();
    /* Nebenkostenabrechnung im normalen Scan → gleich dem Zeitraum zuordnen */
    if(opt.ki&&!ziel.med){
      await nkNachUpload([dok.id],arbeitText);
      var sd=dokById(dok.id);
      if(sd&&sd.nk_id){SCAN_SPEICHERN=null;scannerAus();SCAN_INAPP=false;nkZugeordnetMelden(sd.nk_id);location.replace("#/nebenkosten?id="+sd.nk_id);return;}
    }
    /* Am Vertrag gescannt: leere Vertragsfelder gleich aus dem Dokument füllen */
    if(opt.ki&&ziel.vertrag){var ergS=await vertragErgaenzen(ziel.vertrag,[dok.id]);if(ergS.length){await ladeDaten();toastOk(tf("Ergänzt: {0}",ergS.join(", ")));}}
    scanFertig(dok.id,opt.ki,ziel);
  }catch(e){
    scanFehlerZeigen(errMsg(e));
  }finally{SCAN_SPEICHERN=null;}
}
async function dateienWeg(pfade){if(pfade&&pfade.length)await nebenbei("Aufräumen",function(){return sb.storage.from(BUCKET).remove(pfade);});}
function bilderFuerKi(bilder){return bilder.map(function(b){return {data:bytesBase64(b),mime:"image/jpeg"};});}
/* KI-Auslesung für ein gespeichertes Dokument. quelle: {bilder:[Uint8Array]} oder {pdf:Uint8Array}.
   stufe: Genauigkeit für diesmal (1.29.0), sonst der Standard der Person.
   Liefert "ok", "guthaben" oder "fehler" – das Dokument ist in jedem Fall gespeichert. */
async function kiAuslesen(dok,quelle,med,still,stufe){
  try{
    var body={model:kiStufeVon({stufe:stufe}),lang:curLang};
    if(quelle.pdf){body.fileBase64=bytesBase64(quelle.pdf);body.mimeType="application/pdf";}
    else{body.bilder=bilderFuerKi(quelle.bilder.slice(0,SCAN_KI_SEITEN));body.mimeType="image/jpeg";}
    var antwort=await edgeRuf(EDGE_EXTRACT,body),ext=antwort.dokument||null;
    if(!ext)return "fehler";
    var upd=kiFelder(ext,dok.filename,med);
    upd.ki_pending=false;upd.ohne_ki=false;
    if(dok.seiten)upd.filename=dateiname(upd.titel,ext.datum,dok.filename);   /* nur Scans umbenennen */
    var r=await sb.from("documents").update(upd).eq("id",dok.id);
    if(r.error)throw r.error;
    return "ok";
  }catch(e){
    if(nkKiGesperrt(e)){await kiSpaeter(dok.id);
      var grund=e.code==="ki_guthaben"?t("gespeichert – KI-Guthaben leer, Analyse später"):t("gespeichert – Analyse später")+": "+errMsg(e);
      if(!still)toast(grund,true);return still?grund:"guthaben";}
    if(!still)toast(t("abgelegt, aber KI-Analyse fehlgeschlagen")+": "+errMsg(e),true);
    return "fehler";
  }
}
/* Sprechender Dateiname aus dem KI-Titel: „2026-10-14 Telekom Rechnung.pdf“ */
function dateiname(titel,datum,alt){
  var endung=(String(alt||"").match(/\.[a-z0-9]{2,4}$/i)||[".pdf"])[0].toLowerCase();
  var tt=String(titel||"").replace(/[\\\/:*?"<>|\u0000-\u001f]+/g," ").replace(/\s+/g," ").trim().slice(0,70);
  if(!tt)return alt;
  var d=/^\d{4}-\d{2}-\d{2}$/.test(String(datum||""))?datum+" ":"";
  return d+tt+endung;
}
/* Volltext für die Suche: günstigstes Modell (Haiku sieht höchstens 1568 px, gut 1,1 Megapixel).
   Damit auch Kleingedrucktes lesbar bleibt, geht jede Seite in voller Auflösung als 1–4 leicht
   überlappende Streifen hinaus. 4 Seiten je Aufruf, zwei Aufrufe gleichzeitig, im Hintergrund –
   ein Fehler kostet nur die Suche, nicht das Dokument. seiten: JPEG-Bytes je Seite, ab: erste Seitennummer. */
var STREIFEN_PIXEL=1150000;
async function textStreifen(bytes){
  var img=await bildLaden(new Blob([bytes],{type:"image/jpeg"})),W=img.naturalWidth,H=img.naturalHeight;
  var n=Math.max(1,Math.min(4,Math.ceil(W*H/STREIFEN_PIXEL))),ueber=n>1?Math.round(H*0.025):0,aus=[];
  for(var k=0;k<n;k++){
    var y0=Math.max(0,Math.round(k*H/n)-ueber),y1=Math.min(H,Math.round((k+1)*H/n)+ueber);
    var c=document.createElement("canvas");c.width=W;c.height=y1-y0;
    c.getContext("2d").drawImage(img,0,y0,W,y1-y0,0,0,W,y1-y0);
    aus.push(new Uint8Array(await (await leinwandBlob(c,"image/jpeg",0.85)).arrayBuffer()));
    c.width=c.height=0;
  }
  return aus;
}
function suchtextSpeichern(id,text){return nebenbei("Suchtext",function(){return sb.from("documents").update({volltext:text}).eq("id",id);});}
function kiSpaeter(id){return nebenbei("KI-Merker",function(){return sb.from("documents").update({ki_pending:true}).eq("id",id);});}
async function volltextHolen(docId,seiten,vorher,ab){
  if(!seiten||!seiten.length)return;
  ab=ab||1;
  var pakete=[];for(var i=0;i<seiten.length;i+=4)pakete.push({ab:ab+i,seiten:seiten.slice(i,i+4)});
  var teile=new Array(pakete.length),naechstes=0;
  async function arbeiter(){
    while(naechstes<pakete.length){
      var k=naechstes++,pk=pakete[k];
      try{
        var bilder=[],streifen=[];
        for(var j=0;j<pk.seiten.length;j++){var st=await textStreifen(pk.seiten[j]);streifen.push(st.length);bilder=bilder.concat(st);}
        var b=await edgeRuf(EDGE_EXTRACT,{modus:"text",bilder:bilderFuerKi(bilder),streifen:streifen,ab:pk.ab,mimeType:"image/jpeg",lang:curLang});
        teile[k]=String(b.text||"").trim();
      }catch(e){teile[k]="";}
    }
  }
  await Promise.all([arbeiter(),arbeiter()]);
  var text=[vorher||""].concat(teile).filter(Boolean).join("\n\n").slice(0,200000);
  if(!text)return;
  await suchtextSpeichern(docId,text);
}
/* Volltext eines PDFs, im Hintergrund */
async function volltextAusPdf(docId,pdf){
  if(!pdf)return;
  try{
    var text=await pdfText(pdf);
    if(text)await suchtextSpeichern(docId,text);
  }catch(e){}
}
/* Nach dem Speichern: Scanner zu, Prüfen-Ansicht oder zurück, woher man kam */
function scanFertig(docId,mitKi,ziel){
  var d=dokById(docId);
  ziel=ziel||{};SCAN_SPEICHERN=null;
  scannerAus();SCAN_INAPP=false;
  if(mitKi&&d&&!d.ki_pending&&d.extracted){REVIEW=d;REVIEW_WAHL=null;REVIEW_TROTZDEM=false;location.replace("#/neu");return;}
  toastOk(t("Gespeichert"));
  location.replace(ablageZiel(d,ziel.vertrag?"#/vertrag?id="+ziel.vertrag:ziel.med?(d?"#/gesundheit?doc="+d.id:"#/gesundheit"):"#/dokumente"));
}

/* ================= Seiten an ein bestehendes Dokument anfügen ================= */
/* Neue Fassung hochladen, Eintrag umhängen, erst dann die alte Datei löschen; scheitert der Eintrag, geht die neue Datei wieder */
async function pdfErsetzen(d,bytes,anzahl,vorHochladen){
  if(bytes.length>15*1024*1024)throw hinweisFehler(t("Das PDF wird größer als 15 MB – bitte als eigenes Dokument speichern."));
  if(vorHochladen)vorHochladen();
  var alt=d.storage_path,pfad=neuerPfad(pfadName(String(d.filename||"dokument").replace(/\.pdf$/i,""))+".pdf");
  var up=await hochladenMitWiederholung(pfad,bytes,"application/pdf");
  if(up.error)throw new Error(netzFehler(up.error));
  var r=await sb.from("documents").update({storage_path:pfad,size_bytes:bytes.length,seiten:anzahl,content_hash:await inhaltHash(bytes)}).eq("id",d.id).select("id");
  if(r.error||!r.data||!r.data.length){await dateienWeg([pfad]);throw new Error(r.error?netzFehler(r.error):t("Das Dokument ließ sich nicht ändern."));}
  await dateienWeg([alt]);
  return pfad;
}
async function anfuegenAusfuehren(d,seiten,opt){
  var neuPfade=[];
  if(istPdfDok(d)){
    arbeitText(t("PDF wird erweitert …"));
    var lib=await ladePdfLib();
    var dl=await sb.storage.from(BUCKET).download(d.storage_path);
    if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));
    var doc;
    try{doc=await lib.PDFDocument.load(new Uint8Array(await dl.data.arrayBuffer()));}
    catch(e){throw new Error(/encrypt/i.test(errMsg(e))?t("Dieses PDF ist geschützt – Seiten lassen sich nicht anfügen. Scanne die Seiten als eigenes Dokument."):t("Dieses PDF lässt sich nicht erweitern."));}
    for(var i=0;i<seiten.length;i++){
      var bild=await doc.embedJpg(seiten[i].jpeg),mass=sbSeitenMass(seiten[i].w,seiten[i].h),W=mass[0],H=mass[1];
      doc.addPage([W,H]).drawImage(bild,{x:0,y:0,width:W,height:H});
    }
    var pdfFuerKi=await doc.save();
    neuPfade=[await pdfErsetzen(d,pdfFuerKi,doc.getPageCount(),function(){arbeitText(t("Wird hochgeladen …"));})];
  }else{
    var basis=neuerPfad("seite");
    for(var k=0;k<seiten.length;k++){
      arbeitText(tf("Seite {0} von {1} wird hochgeladen …",k+1,seiten.length));
      var p=basis+(k+1)+".jpg",u=await hochladenMitWiederholung(p,seiten[k].jpeg,"image/jpeg");
      if(u.error){await dateienWeg(neuPfade);throw new Error(netzFehler(u.error));}
      neuPfade.push(p);
    }
    var alle=(d.weitere_seiten||[]).concat(neuPfade);
    var r2=await sb.from("documents").update({weitere_seiten:alle,seiten:1+alle.length}).eq("id",d.id).select("id");
    if(r2.error||!r2.data||!r2.data.length){await dateienWeg(neuPfade);throw new Error(r2.error?netzFehler(r2.error):t("Das Dokument ließ sich nicht ändern."));}
  }
  await entwurfLoeschen();
  var kiNeu=opt.ki,kiBilder=seiten.map(function(s){return s.ki;}).filter(Boolean),med=istMed(d),ganzLesen=false;
  if(kiNeu){
    arbeitText(t("All-Home liest das Dokument … (10–30 Sek.)"));
    var quelle;
    if(pdfFuerKi&&pdfFuerKi.length<=10*1024*1024)quelle={pdf:pdfFuerKi};
    else if(!pdfFuerKi)quelle={bilder:(await bilderDesDokuments(d)).concat(kiBilder)};
    if(quelle){
      var erg=await kiAuslesen(d,quelle,med);
      if(erg==="ok"){
        var vt=await sb.from("documents").select("volltext").eq("id",d.id).maybeSingle(),bisher=(vt&&!vt.error&&vt.data&&vt.data.volltext)||"";
        if(bisher)volltextHolen(d.id,seiten.map(function(x){return x.jpeg;}),bisher,(d.seiten||1)+1);
        else ganzLesen=true;
      }
    }
  }
  await ladeDaten();
  if(ganzLesen)suchtextEinreihen([d.id]);
  var neu=dokById(d.id)||d;
  SCAN_SPEICHERN=null;scannerAus();SCAN_INAPP=false;
  if(kiNeu&&neu.extracted&&!neu.ki_pending){REVIEW=neu;REVIEW_WAHL=null;REVIEW_TROTZDEM=false;location.replace("#/neu");return;}
  toastOk(tn(seiten.length,"{0} Seite angefügt","{0} Seiten angefügt"));
  location.replace(med?"#/gesundheit?doc="+d.id:(d.contract_id&&vertragById(d.contract_id)?"#/vertrag?id="+d.contract_id:"#/dokumente"));
}
/* Bilder eines JPG-Dokuments (für die KI): höchstens SCAN_KI_SEITEN */
async function bilderDesDokuments(d){
  var pfade=[d.storage_path].concat(d.weitere_seiten||[]).slice(0,SCAN_KI_SEITEN),aus=[];
  for(var i=0;i<pfade.length;i++){
    var dl=await sb.storage.from(BUCKET).download(pfade[i]);
    if(!dl.error&&dl.data)aus.push(new Uint8Array(await dl.data.arrayBuffer()));
  }
  return aus;
}
/* Eine PDF-Datei an ein PDF-Dokument hängen (Seiten kopieren) */
async function pdfAnhaengen(docId,datei){
  var d=dokById(docId);if(!d||!datei)return;
  if(datei.size>12*1024*1024){toast(t("PDF größer als 12 MB"),true);return;}
  toast(t("PDF wird angehängt …"));
  try{
    var lib=await ladePdfLib();
    var dl=await sb.storage.from(BUCKET).download(d.storage_path);
    if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));
    var doc,neu;
    try{doc=await lib.PDFDocument.load(new Uint8Array(await dl.data.arrayBuffer()));neu=await lib.PDFDocument.load(new Uint8Array(await datei.arrayBuffer()));}
    catch(e){throw new Error(/encrypt/i.test(errMsg(e))?t("Eines der PDFs ist geschützt – Anhängen geht nicht."):t("Dieses PDF lässt sich nicht erweitern."));}
    var kopie=await doc.copyPages(neu,neu.getPageIndices());kopie.forEach(function(pg){doc.addPage(pg);});
    await pdfErsetzen(d,await doc.save(),doc.getPageCount());
    closeModal(true);await ladeDaten();render();
    suchtextEinreihen([d.id]);
    toastOk(tn(neu.getPageCount(),"{0} Seite angehängt","{0} Seiten angehängt"));
  }catch(e){toast(t("Anhängen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Seiten hinzufügen: bei PDFs Wahl zwischen Scannen und PDF-Datei */
function seitenHinzufuegen(docId){
  var d=dokById(docId);if(!d)return;
  if(!istPdfDok(d)){closeModal(true);scanStart({doc:docId});return;}
  openModal('<h2 class="mhead">'+t("Seiten hinzufügen")+'</h2>'+
    '<div class="mlist">'+
      '<button class="setupcat" data-a="scan" data-doc="'+docId+'">'+ic("camera")+'<span><b>'+t("Scannen")+'</b><br><span class="mut" style="font-size:var(--fs2)">'+t("Mit der Kamera, hinten angefügt")+'</span></span></button>'+
      '<button class="setupcat" data-a="d-pdf-an" data-id="'+docId+'">'+ic("doc")+'<span><b>'+t("PDF-Datei anhängen")+'</b><br><span class="mut" style="font-size:var(--fs2)">'+t("Alle Seiten der Datei kommen hinten dazu")+'</span></span></button>'+
    '</div><input type="file" id="pdfAn" data-id="'+docId+'" accept="application/pdf" hidden>'+
    blattZu(t("Abbrechen")));
}
/* pdf-lib nur bei Bedarf, feste Version mit Prüfsumme – seit 1.33.0 aus dem eigenen Repo (lib/), kein CDN mehr */
var PDFLIB_URL="lib/pdf-lib-1.17.1.min.js";
var PDFLIB_SRI="sha256-D5pcrQeUHwgmWGyU4InYm5GMRuXBfPLVo8b2ZuO8aU8=";
var PDFLIB_LADEN=null;
function ladePdfLib(){
  if(window.PDFLib)return Promise.resolve(window.PDFLib);
  if(PDFLIB_LADEN)return PDFLIB_LADEN;
  PDFLIB_LADEN=new Promise(function(ok,nein){
    var s=document.createElement("script");s.src=PDFLIB_URL;s.integrity=PDFLIB_SRI;
    s.onload=function(){window.PDFLib?ok(window.PDFLib):nein(new Error(t("PDF-Werkzeug konnte nicht geladen werden.")));};
    s.onerror=function(){PDFLIB_LADEN=null;s.remove();nein(new Error(t("PDF-Werkzeug konnte nicht geladen werden.")));};
    document.head.appendChild(s);
  });
  return PDFLIB_LADEN;
}

/* ================= Entwurf (nur auf diesem Gerät) ================= */
function entwurfDb(){
  return new Promise(function(ok,nein){
    try{
      var r=indexedDB.open("allhome-scan",1);
      r.onupgradeneeded=function(){r.result.createObjectStore("entwurf");};
      r.onsuccess=function(){ok(r.result);};r.onerror=function(){nein(r.error);};
    }catch(e){nein(e);}
  });
}
async function entwurfLaden(){
  try{
    var db=await entwurfDb();
    var e=await new Promise(function(ok){var q=db.transaction("entwurf").objectStore("entwurf").get("aktuell");q.onsuccess=function(){ok(q.result||null);};q.onerror=function(){ok(null);};});
    db.close();
    if(!e||!me||!HH||e.user!==me.id||e.hh!==HH.id)return null;
    return e;
  }catch(x){return null;}
}
var ENTWURF_UHR=null;
function entwurfMerken(){
  clearTimeout(ENTWURF_UHR);
  ENTWURF_UHR=setTimeout(async function(){
    if(!SCAN||!me||!HH)return;
    if(!SCAN.seiten.length){entwurfLoeschen();return;}
    var e={user:me.id,hh:HH.id,ziel:SCAN.ziel,format:SCAN.format,zeit:Date.now(),
      seiten:SCAN.seiten.map(function(s){return {id:s.id,blob:s.blob,w:s.w,h:s.h,ecken:s.ecken,dreh:s.dreh,filter:s.filter,erkannt:s.erkannt};})};
    try{var db=await entwurfDb();db.transaction("entwurf","readwrite").objectStore("entwurf").put(e,"aktuell");db.close();}catch(x){}
  },300);
}
async function entwurfLoeschen(){
  clearTimeout(ENTWURF_UHR);
  try{var db=await entwurfDb();await new Promise(function(ok){var tx=db.transaction("entwurf","readwrite");tx.objectStore("entwurf").delete("aktuell");tx.oncomplete=ok;tx.onerror=ok;});db.close();}catch(x){}
}
function entwurfHtml(){
  var e=SCAN.entwurf,n=e.seiten.length,wann=new Date(e.zeit);
  return '<div class="sc-leer"><div class="sc-kopf"><button class="sc-rund" data-s="zu" aria-label="'+esc(t("Schließen"))+'">'+ic("x",22)+'</button><span></span><span></span></div>'+
    '<div class="sc-mitte"><div class="sc-symbol">'+ic("doc",34)+'</div>'+
    '<h2>'+t("Angefangener Scan")+'</h2><p>'+tf("{0} vom {1}, {2} Uhr – nur auf diesem Gerät gespeichert.",tn(n,"{0} Seite","{0} Seiten"),fmtDate(todayISOvon(wann)),String(wann.getHours()).padStart(2,"0")+":"+String(wann.getMinutes()).padStart(2,"0"))+'</p>'+
    '<div class="sc-knoepfe"><button class="btn lg" data-s="entwurf-weiter">'+t("Fortsetzen")+'</button>'+
    '<button class="btn lg ghost danger" data-s="entwurf-weg">'+ic("trash")+' '+t("Verwerfen und neu beginnen")+'</button></div></div></div>';
}
/* Tag eines Zeitstempels in Ortszeit (reine Datumsangaben bleiben, wie sie sind) */
function tsTag(v){var s=String(v==null?"":v);if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;var d=new Date(s);return isNaN(d.getTime())?"":todayISOvon(d);}

/* ================= Bedienung im Scanner ================= */
function scanKlick(ev){
  var b=ev.target.closest("[data-s]");if(!b||!SCAN)return;
  var a=b.getAttribute("data-s"),s=SCAN.seiten[SCAN.akt];
  if(b.closest("#scLeiste")&&$("#scLeiste").__ziehen&&Date.now()-$("#scLeiste").__ziehen<400)return;  /* Ende eines Ziehens ist kein Tipp */
  if(a==="zu"){
    if(!SCAN.seiten.length){entwurfLoeschen();scannerAus();scanZurueck();return;}
    rueckfrage({titel:t("Scan verwerfen?"),text:tn(SCAN.seiten.length,"Die Seite geht verloren.","{0} Seiten gehen verloren."),ja:t("Scan verwerfen"),nein:t("Weiter scannen"),gefahr:true})
      .then(function(ja){if(ja&&SCAN){entwurfLoeschen();scannerAus();scanZurueck();}});
    return;
  }
  if(a==="ausloesen"){ausloesen(false);return;}
  if(a==="auto"){SCAN.auto=!SCAN.auto;SCAN.stabil=null;autoZeichnen();tippSetzen();return;}
  if(a==="linse"){kameraWechseln();return;}
  if(a==="blitz"){
    SCAN.blitz=!SCAN.blitz;
    if(SCAN.track)SCAN.track.applyConstraints({advanced:[{torch:SCAN.blitz}]}).catch(function(){});
    b.classList.toggle("an",SCAN.blitz);return;
  }
  if(a==="galerie"){$("#scGal").click();return;}
  if(a==="kamapp"){$("#scCam").click();return;}
  if(a==="kamera-neu"){scanModus("kamera");return;}
  if(a==="kamera"){
    if(SCAN.modus==="ohnekamera"){$("#scCam").click();return;}
    scanModus("kamera");return;
  }
  if(a==="seiten"){SCAN.ersetzen=null;if(SCAN.seiten.length){SCAN.akt=Math.min(SCAN.akt,SCAN.seiten.length-1);if(SCAN.modus==="kamera")SCAN.akt=SCAN.seiten.length-1;scanModus("seiten");}return;}
  if(a==="vor"){seiteBlaettern(-1);return;}
  if(a==="nach"){seiteBlaettern(1);return;}
  if(a==="waehle"){SCAN.akt=+b.getAttribute("data-i");seitenZeichnen();return;}
  if(a==="filterrow"){SCAN.filterRow=!SCAN.filterRow;seitenZeichnen();return;}
  if(a==="filter"){if(s){s.filter=b.getAttribute("data-f");SCAN.filterStd=s.filter;entwurfMerken();seitenZeichnen();}return;}
  if(a==="filter-alle"){if(s){SCAN.seiten.forEach(function(p){p.filter=s.filter;});entwurfMerken();seitenZeichnen();toast(t("Filter für alle Seiten übernommen"));}return;}
  if(a==="drehen"){if(s){s.dreh=(s.dreh+1)%4;entwurfMerken();seitenZeichnen();}return;}
  if(a==="loeschen"){
    if(!s)return;
    if(s.vUrl)URL.revokeObjectURL(s.vUrl);
    SCAN.seiten.splice(SCAN.akt,1);entwurfMerken();
    if(!SCAN.seiten.length){scanModus("kamera");return;}
    SCAN.akt=Math.min(SCAN.akt,SCAN.seiten.length-1);seitenZeichnen();return;
  }
  if(a==="nochmal"){
    if(!s)return;
    /* Seite ersetzen: Kamera auf, die nächste Aufnahme tritt an ihre Stelle – bis dahin bleibt die alte */
    SCAN.ersetzen=s.id;scanModus("kamera");return;
  }
  if(a==="zuschnitt"){scanModus("zuschnitt");return;}
  if(a==="zs-ab"){scanModus("seiten");return;}
  if(a==="zs-ok"){
    var E=SCAN.zEcken;
    if(!sbKonvex(E)){toast(t("Die Ecken überkreuzen sich – bitte korrigieren."),true);return;}
    s.ecken=E;s.erkannt=true;entwurfMerken();scanModus("seiten");return;
  }
  if(a==="zs-auto"){zuschnittAuto();return;}
  if(a==="zs-ganz"){SCAN.zEcken=[[0,0],[1,0],[1,1],[0,1]];zuschnittSvg();return;}
  if(a==="weiter"){scanModus("speichern");return;}
  if(a==="format"){SCAN.format=b.getAttribute("data-v")==="jpg"?"jpg":"pdf";try{localStorage.setItem("ah_scan_format",SCAN.format);}catch(e){}entwurfMerken();scanModus("speichern");return;}
  if(a==="ki"){SCAN.ki=!SCAN.ki;scanModus("speichern");return;}
  if(a==="ok"){scanSpeichern();return;}
  if(a==="entwurf-weiter"){
    var e2=SCAN.entwurf;SCAN.entwurf=null;
    SCAN.seiten=e2.seiten.map(function(p){return Object.assign({},p);});
    if(e2.format)SCAN.format=e2.format;
    /* Der Entwurf behält sein Ziel, wenn es das noch gibt */
    if(e2.ziel){var z=scanZiel({vertrag:e2.ziel.vertrag,art:e2.ziel.art,med:e2.ziel.med?"1":"",person:e2.ziel.person,doc:e2.ziel.doc,nk:e2.ziel.nk,stufe:SCAN.ziel.stufe||e2.ziel.stufe});
      SCAN.ziel=z;SCAN.ki=scanKiVorgabe(z);if(anfuegenDok())SCAN.ki=false;}
    SCAN.akt=0;scanModus("seiten");return;
  }
  if(a==="entwurf-weg"){entwurfLoeschen();SCAN.entwurf=null;scanModus("kamera");return;}
}

/* ================= Nebenkostenabrechnung =================
   Je Haus und Abrechnungszeitraum genau eine Abrechnung (butler.nk_abrechnungen).
   Die KI liest aus; gerechnet, verglichen und geprüft wird hier – gleiche Eingaben,
   gleiche Ergebnisse. Vergleichswerte: Betriebskostenspiegel des Deutschen Mieterbunds
   (Euro je m² und Monat, Abrechnungsjahr 2024, veröffentlicht am 18.12.2025). */
var NK=[];
var NK_SPIEGEL={jahr:2024,gesamt:2.67,max:3.68};
/* Kategorien nach § 2 BetrKV, zusammengefasst wie im Betriebskostenspiegel.
   sp = Durchschnitt €/m²/Monat, p35a = übliche Einordnung für die Steuer */
var NK_KAT={
  heizung:          {l:"Heizung & Warmwasser",            icon:"heizkoerper",sp:1.32},
  wasser:           {l:"Wasser & Abwasser",               icon:"wasser",sp:0.29},
  grundsteuer:      {l:"Grundsteuer",                     icon:"amt",sp:0.18},
  versicherung:     {l:"Versicherungen",                  icon:"shield",sp:0.31},
  hauswart:         {l:"Hauswart",                        icon:"tool",sp:0.21,p35a:"dienstleistung"},
  gebaeudereinigung:{l:"Gebäudereinigung",                icon:"eimer",sp:0.21,p35a:"dienstleistung"},
  muell:            {l:"Müllbeseitigung",                 icon:"tonne",sp:0.16},
  garten:           {l:"Gartenpflege",                    icon:"baum",sp:0.15,p35a:"dienstleistung"},
  aufzug:           {l:"Aufzug",                          icon:"aufzug",sp:0.20,p35a:"handwerk"},
  beleuchtung:      {l:"Allgemeinstrom",                  icon:"birne",sp:0.06},
  strassenreinigung:{l:"Straßenreinigung & Winterdienst", icon:"besen",sp:0.04,p35a:"dienstleistung"},
  schornstein:      {l:"Schornsteinfeger",                icon:"kamin",sp:0.04,p35a:"handwerk"},
  antenne:          {l:"Antenne, Kabel, Glasfaser",       icon:"antenne",sp:0.07},
  waesche:          {l:"Wäschepflege",                    icon:"waschmaschine",sp:null},
  sonstige:         {l:"Sonstige Betriebskosten",         icon:"doc",sp:0.07},
  nicht_umlagefaehig:{l:"Nicht umlagefähig",              icon:"verbot",sp:null}
};
var NK_SCHLUESSEL=[["","–"],["flaeche","Wohnfläche"],["personen","Personen"],["verbrauch","Verbrauch"],["einheiten","Wohneinheiten"],
  ["miteigentum","Miteigentumsanteile"],["direkt","Direkt zugeordnet"],["sonstig","Sonstiger Schlüssel"]];
var NK_ENERGIE=[["","–"],["gas","Gas"],["oel","Öl"],["fernwaerme","Fernwärme"],["waermepumpe","Wärmepumpe"],["pellets","Pellets / Holz"],["strom","Strom"],["sonstig","Sonstige"]];
var NK_FOSSIL={gas:1,oel:1,fernwaerme:1};
/* CO2KostAufG, Anlage: kg CO2 je m² und Jahr → Anteil des Mieters in % */
var NK_CO2=[[12,100],[17,90],[22,80],[27,70],[32,60],[37,50],[42,40],[47,30],[52,20],[1e9,5]];
var NK_FARBEN=["--nk1","--nk2","--nk3","--nk4","--nk5","--nk6","--nk7"];
var NK_DATEI_ZIEL=null;   /* Abrechnung, an die gewählte Dateien kommen (null = neue) */
/* Adresse wechseln und DANACH fn ausführen – der Adresswechsel schließt sonst ein eben geöffnetes Blatt */
function nkNach(hash,fn){
  if(location.hash===hash){render();fn();return;}
  var h=function(){window.removeEventListener("hashchange",h);setTimeout(fn,0);};
  window.addEventListener("hashchange",h);location.replace(hash);
}

/* ---------- Grundrechnung ---------- */
function nkById(id){return NK.find(function(n){return n.id===id;})||null;}
function nkSortiert(){return NK.slice().sort(function(a,b){return String(a.von).localeCompare(String(b.von));});}
function nkTage(n){return Math.round((Date.parse(n.bis+"T00:00:00Z")-Date.parse(n.von+"T00:00:00Z"))/864e5)+1;}
/* Länge in Kalendermonaten: 1.1.–31.12. sind genau 12, 1.4.–31.12. genau 9; Resttage anteilig */
function nkMonate(n){
  var a=String(n.von).split("-").map(Number),e=new Date(Date.parse(n.bis+"T00:00:00Z")+864e5);
  var letzter=new Date(e.getTime()+864e5).getUTCDate()===1;   /* 31.5.–29.9. sind vier volle Monate (1.41.0) */
  var m=(e.getUTCFullYear()-a[0])*12+(e.getUTCMonth()+1-a[1])-(e.getUTCDate()<a[2]&&!letzter?1:0);
  var anker=Date.parse(addMonthsISO(n.von,m)+"T00:00:00Z");
  return m+Math.max(0,(e.getTime()-anker)/864e5)/30.436875;
}
function nkFaktor(n){var m=nkMonate(n);return m>0?12/m:1;}
function nkVoll(n){return Math.abs(nkMonate(n)-12)<0.35;}
/* Zwei Zeiträume nur vergleichen, wenn beide fast ein Jahr umfassen – sonst verzerren Winter- oder Sommermonate die Hochrechnung */
function nkVergleichbar(a,b){return !!(a&&b)&&nkMonate(a)>=11&&nkMonate(b)>=11;}
/* Je Kategorie: Heizung hängt an der Jahreszeit (beide fast ein Jahr), alles andere lässt sich ab 3 Monaten hochrechnen */
function nkVergleichbarKat(k,a,b){return k==="heizung"?nkVergleichbar(a,b):(!!(a&&b)&&nkMonate(a)>=3&&nkMonate(b)>=3);}
/* „2025“ für ein Kalenderjahr, „2024/25“ für 12 Monate über den Jahreswechsel, sonst Monate */
function nkLabel(n){
  var v=String(n.von),b=String(n.bis);
  if(v.slice(5)==="01-01"&&b.slice(5)==="12-31"&&v.slice(0,4)===b.slice(0,4))return v.slice(0,4);
  if(nkVoll(n))return v.slice(0,4)+"/"+b.slice(2,4);
  return v.slice(5,7)+"/"+v.slice(2,4)+"–"+b.slice(5,7)+"/"+b.slice(2,4);
}
function nkPos(n){return Array.isArray(n&&n.positionen)?n.positionen:[];}
function nkBetrag(p){return numOrNull(p&&p.betrag)||0;}
function nkKatVon(p){return NK_KAT[p&&p.kat]?p.kat:"sonstige";}
function nkSumme(n){return nkPos(n).reduce(function(s,p){return s+nkBetrag(p);},0);}
function nkKat(n){var o={};nkPos(n).forEach(function(p){var k=nkKatVon(p);o[k]=(o[k]||0)+nkBetrag(p);});return o;}
function nkJeM2(betrag,n){var f=numOrNull(n.wohnflaeche);return f>0?betrag/f/nkMonate(n):null;}
/* Abrechnungen ohne Positionen (etwa weil die KI beim Hochladen gesperrt war) zählen bei Vergleichen und Grafiken nicht */
function nkOhneWerte(n){return !nkPos(n).length;}
function nkMitWerten(liste){return liste.filter(function(n){return !nkOhneWerte(n);});}
function nkLeerMitDok(){return nkSortiert().filter(function(n){return nkOhneWerte(n)&&DOCS.some(function(d){return d.nk_id===n.id;});});}
/* mitWerten: nur Abrechnungen mit Positionen (für Kosten- und Flächenvergleiche) */
function nkVorgaenger(n,mitWerten){var l=nkSortiert().filter(function(x){return !mitWerten||x.id===n.id||!nkOhneWerte(x);}),i=l.map(function(x){return x.id;}).indexOf(n.id);return i>0?l[i-1]:null;}
function nkNeueste(){var l=nkSortiert();return l.length?l[l.length-1]:null;}
function nkHeiz(n){return (n&&n.heizung&&typeof n.heizung==="object")?n.heizung:{};}
/* Zähler fernablesbar? (1.36.0) Eigene Angabe, sonst die jüngste frühere. Ein Nein von vor 2027 zählt nicht weiter:
   bis dahin durfte der Vermieter noch umrüsten. null = unbekannt */
function nkFern(n){
  var w=nkHeiz(n).fernablesbar;if(w===true||w===false)return w;
  var l=nkSortiert().filter(function(x){var y=nkHeiz(x).fernablesbar;return x.von<n.von&&(y===true||(y===false&&x.von>="2027-01-01"));});
  return l.length?nkHeiz(l[l.length-1]).fernablesbar:null;
}
async function nkFernSetzen(id,wert){
  var n=nkById(id);if(!n)return;
  try{
    var r=await sb.from("nk_abrechnungen").update({heizung:Object.assign({},nkHeiz(n),{fernablesbar:wert})}).eq("id",id).select("id");
    geschrieben(r,t("Nichts gespeichert – fehlende Berechtigung?"));
    await ladeDaten();render();toastOk(t("Gespeichert"));
  }catch(x){toast(t("Speichern fehlgeschlagen")+": "+errMsg(x),true);}
}
function nkHeizkosten(n){var k=numOrNull(nkHeiz(n).kosten);return k!=null?k:(nkKat(n).heizung||0);}
/* Hauswart: ohne eigene Reinigung/Garten ist der Vergleichswert höher (0,37 statt 0,21) */
function nkSpiegel(k,n){
  var sp=NK_KAT[k]?NK_KAT[k].sp:null;
  if(k==="hauswart"){var kk=nkKat(n);if(!kk.gebaeudereinigung&&!kk.garten)return 0.37;}
  return sp;
}
function nkErgebnis(n){
  var e=numOrNull(n.ergebnis);if(e!=null)return e;
  var v=numOrNull(n.vorauszahlungen);return v!=null?Math.round((nkSumme(n)-v)*100)/100:null;
}
/* Vorschlag für die monatliche Vorauszahlung: Jahreskosten / 12, auf 5 € aufgerundet */
function nkVorschlag(n){var m=nkSumme(n)*nkFaktor(n)/12;return m>0?Math.ceil(m/5)*5:null;}
function monatsEnde(iso){var p=String(iso).split("-").map(Number);return isoAusUTC(new Date(Date.UTC(p[0],p[1],0)));}
/* § 556 Abs. 3 BGB: Abrechnung binnen 12 Monaten nach Zeitraumende, Einwände bis Ende des 12. Monats nach Zugang */
function nkFristAbrechnung(n){return laufzeitEnde(plusTage(n.bis,1),12);}   /* Ende 28.02.2023 → 29.02.2024 */
function nkFristEinwand(n){return n.zugang_am?monatsEnde(addMonthsISO(n.zugang_am,12)):null;}
function nkCo2Anteil(kg){for(var i=0;i<NK_CO2.length;i++)if(kg<NK_CO2[i][0])return NK_CO2[i][1];return 5;}
function nkDelta(neu,alt){return (alt>0)?(neu-alt)/alt:null;}
function prozent(x,d){return (x>0?"+":"")+num(x*100,d==null?0:d)+" %";}
/* Mietvertrag des Hauses (für Zuordnung, Vorauszahlung und Vermieter) */
function aktiverZuerst(l){return l.find(function(c){return c.status==="aktiv";})||l[0]||null;}
function nkMieteVertrag(n){
  if(n&&n.contract_id){var c=vertragById(n.contract_id);if(c)return c;}
  var m=CONTRACTS.filter(function(c){return c.art==="miete";});
  return aktiverZuerst(m);
}

/* ================= Prüfungen =================
   Jede liefert {art, titel, text, betrag?}. art: bad = vermutlich zu viel berechnet / Recht verletzt,
   warn = prüfen, info = Hinweis, gut = alles in Ordnung. Keine Rechtsberatung – nur Anhaltspunkte. */
function nkPruefen(n){
  var h=[],vor=nkVorgaenger(n,true),vorZ=nkVorgaenger(n),summe=nkSumme(n),kat=nkKat(n),heiz=nkHeiz(n),heute=todayISO();
  /* art "bad#kennung": Kennung bleibt gleich, egal in welcher Sprache – damit lässt sich ein Hinweis dauerhaft wegklicken */
  var anz={};
  function dazu(art,titel,text,betrag){
    var a=String(art).split("#"),s=a[1]||"p";anz[s]=(anz[s]||0)+1;
    h.push({art:a[0],titel:titel,text:text,betrag:betrag==null?null:Math.round(betrag*100)/100,id:n.id+":"+s+(anz[s]>1?"-"+anz[s]:"")});
  }
  var erg=nkErgebnis(n);
  /* ---- Fristen & Formales ---- */
  var frist=nkFristAbrechnung(n);
  if(n.zugang_am&&n.zugang_am>frist){
    if(erg!=null&&erg>0)dazu("bad#abrechnung-zu-spaet-nachzahlun",t("Abrechnung zu spät – Nachzahlung meist nicht fällig"),
      tf("Sie kam am {0}, abrechnen musste der Vermieter bis {1} (§ 556 Abs. 3 BGB). Eine Nachforderung ist dann in der Regel ausgeschlossen, außer er hat die Verspätung nicht zu vertreten.",fmtDate(n.zugang_am),fmtDate(frist)),erg);
    else dazu("info#abrechnung-kam-verspaetet",t("Abrechnung kam verspätet"),tf("Frist war der {0} – ein Guthaben steht dir trotzdem zu.",fmtDate(frist)));
  }
  if(nkMonate(n)>12.1)dazu("warn#zeitraum-laenger-als-12-monate",t("Zeitraum länger als 12 Monate"),tf("{0} Tage abgerechnet – zulässig sind höchstens 12 Monate.",nkTage(n)));
  var einwand=nkFristEinwand(n);
  if(einwand&&einwand>=heute)dazu("info#einwaende-bis-moeglich",tf("Einwände bis {0} möglich",fmtDate(einwand)),t("Bis zum Ende des zwölften Monats nach Zugang kannst du der Abrechnung widersprechen und Belege einsehen."));
  if(!n.zugang_am)dazu("info#zugangsdatum-fehlt",t("Zugangsdatum fehlt"),t("Trag ein, wann die Abrechnung ankam – dann rechnet All-Home die Fristen."));
  if(vor){
    var fa=numOrNull(vor.wohnflaeche),fn=numOrNull(n.wohnflaeche);
    if(fa&&fn&&Math.abs(fa-fn)>0.05)dazu("warn#wohnflaeche-geaendert",t("Wohnfläche geändert"),tf("Vorher {0} m², jetzt {1} m² – das verschiebt alle flächenbezogenen Kosten.",num(fa,2),num(fn,2)));
    var sa={},sn={};
    nkPos(vor).forEach(function(p){if(p.schluessel)sa[nkKatVon(p)]=p.schluessel;});
    nkPos(n).forEach(function(p){if(p.schluessel)sn[nkKatVon(p)]=p.schluessel;});
    Object.keys(sn).forEach(function(k){
      if(sa[k]&&sa[k]!==sn[k])dazu("warn#verteilerschluessel-geaendert-"+k,tf("Verteilerschlüssel geändert: {0}",t(NK_KAT[k].l)),
        tf("Vorher „{0}“, jetzt „{1}“. Ein Wechsel ist nur in engen Grenzen erlaubt – lass dir den Grund nennen.",t(schluesselName(sa[k])),t(schluesselName(sn[k]))));
    });
  }
  /* Lücke/Überschneidung: auch zu einer Abrechnung, die noch nicht ausgelesen ist */
  if(vorZ){
    var nachVor=addMonthsISO(vorZ.bis,0);
    var tagNach=isoAusUTC(new Date(Date.parse(vorZ.bis+"T00:00:00Z")+864e5));
    if(n.von>tagNach)dazu("info#luecke-zur-vorigen-abrechnung",t("Lücke zur vorigen Abrechnung"),tf("Die vorige endete am {0}, diese beginnt am {1}.",fmtDate(nachVor),fmtDate(n.von)));
    else if(n.von<tagNach)dazu("warn#zeitraeume-ueberschneiden-sich",t("Zeiträume überschneiden sich"),tf("Die vorige endete am {0}, diese beginnt schon am {1}.",fmtDate(nachVor),fmtDate(n.von)));
  }
  var vz=numOrNull(n.vorauszahlungen),ergStand=numOrNull(n.ergebnis);
  if(vz!=null&&ergStand!=null&&summe>0&&Math.abs(summe-vz-ergStand)>1)
    dazu("warn#rechnung-geht-nicht-auf",t("Rechnung geht nicht auf"),tf("Kosten {0} − Vorauszahlungen {1} = {2}, auf der Abrechnung steht {3}. Vielleicht fehlt eine Position.",eur(summe),eur(vz),eur(summe-vz),eur(ergStand)));
  /* ---- Plausibilität: typische Lese- und Tippfehler ---- */
  var fl=numOrNull(n.wohnflaeche),pe=numOrNull(n.personen);
  if(fl!=null&&(fl<10||fl>400))dazu("warn#wohnflaeche-pruefen",t("Wohnfläche prüfen"),tf("{0} m² sind für eine Wohnung ungewöhnlich – steht hier vielleicht die Fläche des ganzen Hauses?",num(fl,2)));
  if(pe!=null&&(pe<0||pe>12))dazu("warn#personenzahl-pruefen",t("Personenzahl prüfen"),tf("{0} Personen sind für eine Wohnung ungewöhnlich – steht hier vielleicht die Zahl des ganzen Hauses?",num(pe,1)));
  if(n.bis>heute)dazu("warn#zeitraum-endet-in-der-zukunft",t("Zeitraum endet in der Zukunft"),tf("Eingetragen ist der {0} – bitte die Daten prüfen.",fmtDate(n.bis)));
  if(n.zugang_am&&n.zugang_am<n.bis)dazu("warn#erhalten-vor-ende-des-zeitraum",t("Erhalten vor Ende des Zeitraums?"),tf("Als Zugang steht der {0}, der Zeitraum endet aber erst am {1}.",fmtDate(n.zugang_am),fmtDate(n.bis)));
  if(n.erstellt_am&&n.zugang_am&&n.erstellt_am>n.zugang_am)dazu("warn#datum-pruefen",t("Datum prüfen"),tf("Die Abrechnung ist vom {0}, erhalten am {1} – das passt nicht zusammen.",fmtDate(n.erstellt_am),fmtDate(n.zugang_am)));
  var zuGross=nkPos(n).filter(function(p){var hs=numOrNull(p.haus);return hs!=null&&hs>0&&nkBetrag(p)>hs+0.5;});
  if(zuGross.length)dazu("warn#anteil-groesser-als-die-hausko",t("Anteil größer als die Hauskosten"),tf("Bei {0} ist dein Anteil höher als die Kosten des ganzen Hauses – vermutlich ein Lese- oder Rechenfehler.",zuGross.map(function(p){return p.bez||t(NK_KAT[nkKatVon(p)].l);}).join(", ")));
  var arbZuGross=nkPos(n).filter(function(p){var b=numOrNull(p.p35a_betrag);return b!=null&&b>nkBetrag(p)+0.5;});
  if(arbZuGross.length)dazu("warn#arbeitskosten-groesser-als-die",t("Arbeitskosten größer als die Position"),tf("Bei {0} sind die Arbeitskosten (§ 35a) höher als der Betrag selbst.",arbZuGross.map(function(p){return p.bez||t(NK_KAT[nkKatVon(p)].l);}).join(", ")));
  var hkAng=numOrNull(heiz.kosten),hkPos=kat.heizung||0;
  if(hkAng!=null&&hkAng>0&&hkPos>0&&Math.abs(hkAng-hkPos)>Math.max(1,hkPos*0.01))
    dazu("warn#heizkosten-weichen-ab",t("Heizkosten weichen ab"),tf("Im Heizungsteil stehen {0}, die Heizungs-Positionen ergeben {1}. Eines davon stimmt nicht – bitte mit dem Papier vergleichen.",eur(hkAng),eur(hkPos)));
  /* ---- Umlagefähigkeit ---- */
  var nu=[],nuSumme=0;
  nkPos(n).forEach(function(p){
    var bez=String(p.bez||"");
    var verdacht=nkKatVon(p)==="nicht_umlagefaehig"||(nkKatVon(p)!=="heizung"&&/verwalt|instandh|reparat|rücklage|ruecklage|kontof|bankgeb|porto|mahngeb|leerstand/i.test(bez));
    if(/rauch/i.test(bez)&&/miete|leasing|mietgeb/i.test(bez))verdacht=true;    /* BGH VIII ZR 379/20: Miete für Rauchmelder nicht umlagefähig */
    if(verdacht&&nkBetrag(p)>0){nu.push(bez||t(NK_KAT[nkKatVon(p)].l));nuSumme+=nkBetrag(p);}
  });
  if(nuSumme>0)dazu("bad#nicht-umlagefaehige-kosten",t("Nicht umlagefähige Kosten"),
    tf("{0} – Verwaltung, Instandhaltung, Reparaturen, Rücklagen, Bankgebühren oder gemietete Rauchmelder dürfen Mietern nicht berechnet werden.",nu.join(", ")),nuSumme);
  /* § 2 Nr. 15 BetrKV: seit 1.7.2024 keine Gebühren für den TV-Empfang mehr – Betriebsstrom und Wartung der Anlage schon.
     Glasfaser-Bereitstellungsentgelt höchstens 60 € je Wohnung und Jahr */
  var kabel=0,kabelUnklar=0,glas=0;
  nkPos(n).forEach(function(p){
    if(nkKatVon(p)!=="antenne")return;
    var bez=String(p.bez||"");
    if(/glasfaser/i.test(bez)){glas+=nkBetrag(p);return;}
    if(/strom|wartung|prüf|pruef|inspektion|einstell/i.test(bez))return;
    if(n.bis<"2024-07-01")return;
    var ab=n.von>"2024-07-01"?n.von:"2024-07-01";
    var anteil=(Date.parse(n.bis+"T00:00:00Z")-Date.parse(ab+"T00:00:00Z")+864e5)/(nkTage(n)*864e5);
    var teil=nkBetrag(p)*Math.max(0,Math.min(1,anteil));
    if(/kabel|tv|fernseh|grundgeb|sammel|nutzungsentgelt|urheber|vodafone|pyur|columbus|unitymedia|primacom|netcologne/i.test(bez))kabel+=teil;else kabelUnklar+=teil;
  });
  if(kabel>=1)dazu("bad#kabel-tv-seit-1-7-2024-nicht-m",t("Kabel-TV seit 1.7.2024 nicht mehr umlagefähig"),t("Das Nebenkostenprivileg ist entfallen. Gebühren für den TV-Empfang (Kabelanschluss, Sammelvertrag) darf der Vermieter für die Zeit ab Juli 2024 nicht mehr berechnen – nur noch Betriebsstrom und Wartung der Anlage."),kabel);
  if(kabelUnklar>=1)dazu("warn#antennenkosten-pruefen",t("Antennenkosten prüfen"),t("Seit Juli 2024 sind nur noch Betriebsstrom und Wartung der Antennenanlage umlagefähig, keine Gebühren für den TV-Empfang. Lass dir aufschlüsseln, was hier enthalten ist."),kabelUnklar);
  if(glas*nkFaktor(n)>60.5)dazu("warn#glasfaser-entgelt-ueber-60-im",t("Glasfaser-Entgelt über 60 € im Jahr"),tf("Für die Bereitstellung eines Glasfasernetzes dürfen höchstens 60 € je Wohnung und Jahr umgelegt werden – hier sind es {0} (auf 12 Monate gerechnet).",eur(glas*nkFaktor(n))),glas*nkFaktor(n)-60);
  if(kat.sonstige>0)dazu("info#sonstige-betriebskosten",t("Sonstige Betriebskosten"),t("Nur zulässig, wenn jede Kostenart im Mietvertrag ausdrücklich vereinbart ist (z. B. Dachrinnenreinigung, Rauchmelder-Wartung)."));
  /* ---- Heizkosten (HeizkostenV, CO2KostAufG) ---- */
  var hk=nkHeizkosten(n);
  if(hk>0){
    var va=numOrNull(heiz.verbrauchsanteil_pct);
    if(va!=null&&(va<50||va>70))dazu("warn#verbrauchsanteil",tf("Verbrauchsanteil {0} %",num(va,0)),t("Die Heizkostenverordnung verlangt, dass 50 bis 70 % nach Verbrauch abgerechnet werden."));
    if(heiz.verbrauchsabhaengig===false)dazu("bad#heizkosten-nicht-nach-verbrauc",t("Heizkosten nicht nach Verbrauch abgerechnet"),t("Dann darfst du deinen Heizkostenanteil um 15 % kürzen (§ 12 HeizkostenV)."),hk*0.15);
    var fossil=NK_FOSSIL[heiz.energietraeger]||!heiz.energietraeger;
    if(heiz.co2_ausgewiesen===false&&n.von>="2023-01-01"&&fossil)   /* § 11 Abs. 2 CO2KostAufG: Zeiträume ab 1.1.2023 */
      dazu("bad#co2-kostenaufteilung-fehlt",t("CO2-Kostenaufteilung fehlt"),t("Seit 2023 muss der Vermieter den CO2-Anteil nach dem Stufenmodell ausweisen. Fehlt er, darfst du die Heizkosten um 3 % kürzen (§ 7 Abs. 4 CO2KostAufG)."),hk*0.03);
    var kg=numOrNull(heiz.co2_kg_m2),ma=numOrNull(heiz.co2_mieteranteil_pct);
    if(kg!=null&&ma!=null&&Math.abs(nkCo2Anteil(kg)-ma)>0.5)
      dazu("warn#co2-anteil-passt-nicht-zur-stu",t("CO2-Anteil passt nicht zur Stufe"),tf("Bei {0} kg CO2 je m² trägst du laut Gesetz {1} %, berechnet wurden {2} %.",num(kg,1),nkCo2Anteil(kg),num(ma,0)));
    if(n.von>="2027-01-01"&&nkFern(n)===false)   /* § 5 Abs. 3, § 12 Abs. 1 Satz 2 HeizkostenV: Frist war der 31.12.2026 */
      dazu("bad#zaehler-nicht-fernablesbar",t("Zähler nicht aus der Ferne ablesbar"),t("Seit 2027 müssen Zähler für Heizung und Warmwasser aus der Ferne ablesbar sein. Sonst darfst du die Heizkosten um 3 % kürzen (§ 5 Abs. 3, § 12 HeizkostenV) – außer die Umrüstung ist technisch nicht möglich oder unverhältnismäßig teuer."),hk*0.03);
    if(heiz.uvi===false&&heiz.fernablesbar===true&&n.bis>="2022-01-01")
      dazu("bad#monatliche-verbrauchsinfo-fehl",t("Monatliche Verbrauchsinfo fehlt"),t("Bei fernablesbaren Zählern muss der Vermieter monatlich über den Verbrauch informieren. Sonst darfst du um 3 % kürzen (§ 12 HeizkostenV)."),hk*0.03);
  }
  /* ---- Vergleich ---- */
  var flaeche=numOrNull(n.wohnflaeche);
  if(flaeche>0){
    Object.keys(kat).forEach(function(k){
      var sp=nkSpiegel(k,n),jm=nkJeM2(kat[k],n);
      if(!sp||jm==null)return;
      if(k==="antenne"&&kabel+kabelUnklar>=kat[k]-1)return;   /* ganz gestrichen – Vergleich sagt nichts mehr */
      if(jm>sp*1.5&&kat[k]*nkFaktor(n)>=60)
        dazu("warn#ueber-durchschnitt-"+k,tf("{0} deutlich über dem Durchschnitt",t(NK_KAT[k].l)),tf("{0} je m² und Monat – im Schnitt sind es {1} (Betriebskostenspiegel {2}).",eur(jm),eur(sp),NK_SPIEGEL.jahr));
    });
    var ges=nkJeM2(summe,n);
    if(ges!=null&&ges>NK_SPIEGEL.max)dazu("warn#nebenkosten-insgesamt-sehr-hoc",t("Nebenkosten insgesamt sehr hoch"),tf("{0} je m² und Monat – selbst mit allen Kostenarten liegt der Schnitt bei {1}.",eur(ges),eur(NK_SPIEGEL.max)));
  }else if(summe>0)dazu("info#wohnflaeche-fehlt",t("Wohnfläche fehlt"),t("Mit der Wohnfläche vergleicht All-Home deine Kosten mit dem Betriebskostenspiegel."));
  if(vor){
    var ka=nkKat(vor),fv=nkFaktor(vor),fn2=nkFaktor(n);
    Object.keys(kat).forEach(function(k){
      if(!nkVergleichbarKat(k,vor,n))return;
      var a=(ka[k]||0)*fv,b=kat[k]*fn2;
      if(a>0&&b-a>=40&&(b-a)/a>=0.2)
        dazu("warn#veraenderung-"+k,tf("{0}: {1} gegenüber {2}",t(NK_KAT[k].l),prozent((b-a)/a),nkLabel(vor)),
          k==="grundsteuer"&&n.bis>="2025-01-01"
            ?t("Seit 2025 gilt die neue Grundsteuer – höhere Bescheide sind möglich. Lass dir den Bescheid zeigen.")
            :tf("Hochgerechnet auf 12 Monate {0} statt {1}. Belege einsehen und Grund erfragen.",eur(b),eur(a)));
    });
  }
  var neueste=nkNeueste(),aktuell=!neueste||neueste.id===n.id;   /* alte Abrechnungen: der Rat käme zu spät */
  if(aktuell&&erg!=null&&erg>0){
    var vor2=nkVorschlag(n),neu=numOrNull(n.vorauszahlung_neu),jetzt=neu!=null?neu:(nkMieteVertrag(n)&&numOrNull((nkMieteVertrag(n).details||{}).nebenkosten));
    if(vor2&&(jetzt==null||vor2>jetzt+4))dazu("info#vorauszahlung-auf-anheben",tf("Vorauszahlung auf {0} anheben?",eur(vor2)),tf("So deckt sie die Kosten dieses Zeitraums – statt {0} Nachzahlung im nächsten Jahr.",eur(erg)));
  }else if(aktuell&&erg!=null&&erg<-150){
    var vor3=nkVorschlag(n);
    if(vor3)dazu("info#vorauszahlung-senken-moeglich",t("Vorauszahlung senken möglich"),tf("{0} Guthaben – {1} im Monat würden die Kosten decken. Eine Senkung kannst du verlangen (§ 560 Abs. 4 BGB).",eur(-erg),eur(vor3)));
  }
  /* ---- Steuer (§ 35a EStG) ---- */
  var st=nkSteuer(n);
  if(st.dienst+st.handwerk>0)dazu("info#steuer-bis-ermaessigung",tf("Steuer: bis {0} Ermäßigung",eur(st.ermaessigung)),
    tf("20 % der Arbeitskosten aus Hausmeister, Reinigung, Garten, Winterdienst ({0}) und Wartung/Schornsteinfeger ({1}) zählen bei der Einkommensteuer (§ 35a EStG).",eur(st.dienst),eur(st.handwerk)));
  if(!h.some(function(x){return x.art==="bad"||x.art==="warn";}))dazu("gut#keine-auffaelligkeiten-gefunde",t("Keine Auffälligkeiten gefunden"),t("Fristen, umlagefähige Posten, Heizkosten und Vergleichswerte sind unauffällig."));
  var reihe={bad:0,warn:1,info:2,gut:3};
  return h.sort(function(a,b){return reihe[a.art]-reihe[b.art];});
}
function schluesselName(k){var s=NK_SCHLUESSEL.find(function(x){return x[0]===k;});return s?s[1]:String(k||"–");}
/* § 35a: begünstigte Arbeitskosten – ausgewiesener Betrag, sonst die Position selbst (Obergrenze unbekannt) */
function nkSteuer(n){
  var d=0,hw=0,geschaetzt=false;
  nkPos(n).forEach(function(p){
    var art=p.p35a||null;if(!art)return;
    var b=numOrNull(p.p35a_betrag);if(b==null){b=nkBetrag(p);geschaetzt=true;}
    if(art==="dienstleistung")d+=b;else if(art==="handwerk")hw+=b;
  });
  return {dienst:d,handwerk:hw,ermaessigung:Math.min(d*0.2,4000)+Math.min(hw*0.2,1200),geschaetzt:geschaetzt};
}
function nkAuffaellig(n){return nkPruefen(n).filter(function(x){return x.art==="bad"&&!nkHinweisWeg(x);});}

/* ================= Übersicht ================= */
/* Sprungleiste (1.31.0): lange Seiten bekommen oben Knöpfe zu ihren Abschnitten; die Leiste klebt beim Scrollen oben.
   Knöpfe statt #-Links – die Adresse gehört dem Router. ziele = [[id, Text], …]; leere fallen weg, ab zwei erscheint sie. */
function sprungLeiste(ziele){
  ziele=(ziele||[]).filter(Boolean);
  if(ziele.length<2)return "";
  return '<nav class="sprung" aria-label="'+esc(t("Abschnitte"))+'">'+ziele.map(function(z){
    return '<button type="button" data-a="sprung" data-z="'+esc(z[0])+'">'+esc(z[1])+'</button>';
  }).join("")+'</nav>';
}
function sprungZu(id){
  var z=id&&document.getElementById(id);if(!z)return;
  var ruhig=false;try{ruhig=window.matchMedia("(prefers-reduced-motion: reduce)").matches;}catch(e){}
  z.scrollIntoView({block:"start",behavior:ruhig?"auto":"smooth"});
  if(!z.hasAttribute("tabindex"))z.setAttribute("tabindex","-1");
  try{z.focus({preventScroll:true});}catch(e){}
}
function viewNebenkosten(){
  var p=route().params;
  if(p.id){var n=nkById(p.id);if(n)return nkDetail(n);}
  var alle=nkSortiert(),liste=nkMitWerten(alle),c=nkMieteVertrag(null);
  var kopf=zurueck(p.von==="vertrag"&&c?"#/vertrag?id="+c.id:"#/dokumente",p.von==="vertrag"&&c?(c.anbieter||t("Miete")):t("Dokumente"))+
    seitenTitel(t("Nebenkosten"));
  if(!alle.length&&TEIL_FEHLT.nk)return kopf+teilFehltHtml("nk");
  if(!alle.length)return kopf+'<section class="card"><div class="empty"><div class="ei">'+ic("euro",28)+'</div>'+
    '<h2>'+t("Noch keine Abrechnung")+'</h2>'+
    '<p>'+t("Lege jedes Jahr die Nebenkostenabrechnung ab – All-Home liest sie aus, vergleicht die Jahre und prüft Fristen, umlagefähige Posten und Heizkosten.")+'</p></div>'+
    nkHinzuKnoepfe()+'</section>'+nkOffenKarte();
  kopf+=(HH?'<p class="hint" style="margin:-6px 0 14px">'+esc(HH.name||"")+(c?" · "+esc(c.anbieter||""):"")+'</p>':"");
  if(!liste.length)return kopf+nkOffenKarte()+nkListeKarte(alle);
  var neu=liste[liste.length-1],vor=nkVorgaenger(neu,true),summe=nkSumme(neu),erg=nkErgebnis(neu);
  var d=nkVergleichbar(neu,vor)?nkDelta(summe*nkFaktor(neu),nkSumme(vor)*nkFaktor(vor)):null,jm=nkJeM2(summe,neu);
  var hinweise=nkPruefen(neu).filter(function(x){return x.art!=="gut";});
  var hatAuff=hinweise.some(function(x){return !nkHinweisWeg(x);}),hatEntw=liste.length>1||nkPos(neu).length>0;
  return kopf+
    sprungLeiste([hatAuff?["nk-auff",t("Auffälligkeiten")]:null,hatEntw?["nk-entw",t("Entwicklung")]:null,hatEntw?["nk-kat",t("Kategorien")]:null,["nk-abr",t("Abrechnungen")]])+
    nkOffenKarte()+
    /* Kennzahlen des neuesten Zeitraums */
    '<div class="kpis k3 nkkpi">'+
      '<div class="kpi"><div class="kl">'+tf("Kosten {0}",nkLabel(neu))+'</div><div class="kv">'+eur0(summe)+'</div>'+
        '<div class="ks">'+(d!=null?'<span class="nkd '+(d>0.005?"hoch":(d<-0.005?"runter":""))+'">'+prozent(d)+'</span> '+t("ggü. Vorjahr"):(nkVoll(neu)?(vor?t("Vorjahr nur Teilzeitraum"):""):t("Teilzeitraum")))+'</div></div>'+
      '<div class="kpi"><div class="kl">'+t("Je m² und Monat")+'</div><div class="kv">'+(jm!=null?eur(jm):"–")+'</div>'+
        '<div class="ks">'+tf("Schnitt {0}",eur(NK_SPIEGEL.gesamt))+'</div></div>'+
      '<div class="kpi"><div class="kl">'+(erg!=null&&erg<0?t("Guthaben"):t("Nachzahlung"))+'</div><div class="kv">'+(erg!=null?eur0(Math.abs(erg)):"–")+'</div>'+
        '<div class="ks">'+(neu.erledigt?sym("check")+" "+t("erledigt"):(erg!=null&&erg!==0?t("offen"):""))+'</div></div>'+
    '</div>'+
    /* Hinweise des neuesten Zeitraums */
    (hatAuff?'<div class="sect" id="nk-auff">'+tf("Auffälligkeiten {0}",nkLabel(neu))+'</div>'+nkHinweisListe(hinweise,"u:"+neu.id,null):"")+
    /* Entwicklung */
    (hatEntw?'<div class="sect" id="nk-entw">'+t("Entwicklung")+'</div>'+
      '<section class="card">'+nkSaeulen(liste)+'</section>'+
      (liste.some(function(n){return numOrNull(n.wohnflaeche)>0;})?'<section class="card" style="margin-top:12px">'+nkLinie(liste)+'</section>':"")+
      '<div class="sect" id="nk-kat">'+t("Kosten je Kategorie")+'</div>'+
      '<section class="card">'+nkMatrixHtml(liste)+'</section>':"")+
    (vor?nkTreiber(neu,vor):"")+
    nkaKarte()+
    nkListeKarte(alle)+
    '<div class="factions" style="margin-top:16px"><button class="btn ghost" data-a="nk-csv">'+ic("doc")+' '+t("Steuerübersicht (CSV)")+'</button></div>'+
    '<p class="hint" style="margin-top:14px">'+tf("Vergleichswerte: Betriebskostenspiegel des Deutschen Mieterbunds, Abrechnungsjahr {0}. Hinweise sind Anhaltspunkte, keine Rechtsberatung.",NK_SPIEGEL.jahr)+'</p>';
}
/* Alle Abrechnungen, neueste oben; ohne Positionen: „noch nicht ausgelesen“ statt 0 € */
function nkListeKarte(alle){
  return '<div class="sect" id="nk-abr">'+t("Abrechnungen")+'</div>'+
    '<section class="card"><div class="dlist">'+alle.slice().reverse().map(function(n){
      var leer=nkOhneWerte(n),e=nkErgebnis(n),auff=leer?0:nkAuffaellig(n).length;
      return '<a class="drow3" href="#/nebenkosten?id='+n.id+'">'+
        '<span class="di">'+sym("beleg_haus")+'</span><span class="db"><span class="dn">'+esc(nkLabel(n))+(leer?"":' · '+eur(nkSumme(n)))+'</span>'+
        '<span class="dm"><span>'+fmtDate(n.von)+'–'+fmtDate(n.bis)+'</span>'+
          (leer?'<span class="pill warnp">'+t("noch nicht ausgelesen")+'</span>':"")+
          (e!=null?'<span>'+(e<0?t("Guthaben")+" "+eur(-e):t("Nachzahlung")+" "+eur(e))+'</span>':"")+
          (auff?'<span class="pill warnp">'+tn(auff,"{0} Auffälligkeit","{0} Auffälligkeiten")+'</span>':"")+
          (n.erledigt?'<span>'+sym("check")+'</span>':"")+'</span></span>'+
        '<span class="go">'+ic("right",16)+'</span></a>';
    }).join("")+'</div>'+nkHinzuKnoepfe()+'</section>';
}
function nkHinzuKnoepfe(nkId){
  var c=nkMieteVertrag(null);
  return '<div class="factions" style="margin-top:14px">'+
    '<button class="btn" data-a="scan" data-nk="'+(nkId||"neu")+'"'+(c?' data-vertrag="'+c.id+'"':"")+'>'+ic("camera")+' '+(nkId?t("Seite scannen"):t("Abrechnung scannen"))+'</button>'+
    '<button class="btn ghost" data-a="nk-datei"'+(nkId?' data-id="'+nkId+'"':"")+'>'+ic("folder")+' '+t("Datei auswählen")+'</button>'+
    (nkId?"":'<button class="btn ghost" data-a="nk-neu">'+ic("pencil")+' '+t("Von Hand eintragen")+'</button>')+
  '</div>';
}
/* Auffälligkeit (1.31.0): Titel und Betrag zuerst, die Erklärung hinter „Warum?“ */
function nkHinweisHtml(x,weg){
  var art=x.art==="gut"?"good":x.art;
  return '<div class="sug '+art+'"><span class="si">'+ic(x.art==="bad"?"alert":(x.art==="warn"?"alert":(x.art==="gut"?"check":"info")))+'</span>'+
    '<div class="sb2"><div class="st">'+esc(x.titel)+(x.betrag?' <span class="nkbetrag">'+eur(x.betrag)+'</span>':"")+'</div>'+
      (x.text?'<details class="warum"><summary>'+t("Warum?")+ic("down",14)+'</summary><div class="sx">'+esc(x.text)+'</div></details>':"")+'</div>'+
    (weg===true&&x.id&&x.art!=="gut"?'<button class="dis" data-a="weg" data-key="'+esc("nkh:"+x.id)+'" aria-label="'+esc(t("Ausblenden"))+'" title="'+esc(t("Ausblenden"))+'">'+ic("x",16)+'</button>':"")+'</div>';
}
/* Hinweisliste: höchstens 3 sichtbar, der Rest zum Aufklappen; weggeklickte (je Person gespeichert) bleiben weg */
var NKH_AUF={};
/* Startseiten-Vorschlag gilt als weggeklickt, wenn ein früher weggeklickter Vorschlag derselben Abrechnung alle heutigen Auffälligkeiten schon enthielt */
function nkVorschlagWeg(id,badIds){
  var p="nk:"+id+":";
  return weggeklickt().some(function(k){if(k.indexOf(p)!==0)return false;var alt=k.slice(p.length).split("+");return badIds.every(function(b){return alt.indexOf(b)>=0;});});
}
function nkHinweisWeg(x){return !!x&&x.art!=="gut"&&istWeg("nkh:"+x.id);}
function nkHinweisListe(alle,schl,einId){
  var sicht=alle.filter(function(x){return !nkHinweisWeg(x);}),aus=alle.length-sicht.length,auf=!!NKH_AUF[schl],rest=sicht.length-3;
  return (sicht.length?'<div class="sugs">'+sicht.slice(0,auf?sicht.length:3).map(function(x){return nkHinweisHtml(x,true);}).join("")+'</div>':"")+
    (rest>0?'<button class="nkhmehr'+(auf?" auf":"")+'" data-a="nkh-auf" data-k="'+esc(schl)+'" aria-expanded="'+auf+'">'+
      (auf?t("Weniger anzeigen"):tf("{0} weitere anzeigen",rest))+ic("down",16)+'</button>':"")+
    (einId&&aus?'<button class="nkhein" data-a="nkh-ein" data-id="'+esc(einId)+'">'+tf("{0} ausgeblendet – einblenden",aus)+'</button>':"");
}
/* Größte Veränderungen gegenüber dem vorigen Zeitraum (auf 12 Monate gerechnet) */
function nkTreiber(n,vor){
  var a=nkKat(vor),b=nkKat(n),fa=nkFaktor(vor),fb=nkFaktor(n),keys={};
  Object.keys(a).concat(Object.keys(b)).forEach(function(k){keys[k]=1;});
  var l=Object.keys(keys).filter(function(k){return nkVergleichbarKat(k,vor,n);}).map(function(k){return {k:k,diff:(b[k]||0)*fb-(a[k]||0)*fa,alt:(a[k]||0)*fa};})
    .filter(function(x){return Math.abs(x.diff)>=5;}).sort(function(x,y){return Math.abs(y.diff)-Math.abs(x.diff);}).slice(0,4);
  if(!l.length)return "";
  return '<div class="sect">'+tf("Kostentreiber {0} gegenüber {1}",nkLabel(n),nkLabel(vor))+'</div><section class="card"><div class="nktreib">'+
    l.map(function(x){
      return '<div class="nktr"><span>'+sym(NK_KAT[x.k].icon)+' '+esc(t(NK_KAT[x.k].l))+'</span>'+
        '<span class="nkd '+(x.diff>0?"hoch":"runter")+'">'+(x.diff>0?"+":"−")+eur0(Math.abs(x.diff))+(x.alt>0?" ("+prozent(x.diff/x.alt)+")":"")+'</span></div>';
    }).join("")+'</div><p class="hint" style="margin-top:8px">'+t("Auf 12 Monate gerechnet.")+'</p></section>';
}

/* ---------- Grafiken (eigenes SVG, Farben aus dem Design) ---------- */
function nkGruppen(liste){
  var tot={};
  liste.forEach(function(n){var k=nkKat(n),f=nkFaktor(n);Object.keys(k).forEach(function(x){tot[x]=(tot[x]||0)+k[x]*f;});});
  var reihe=Object.keys(tot).sort(function(a,b){return tot[b]-tot[a];});
  var haupt=reihe.slice(0,6),farbe={},frei=NK_FARBEN.slice(2);
  if(haupt.indexOf("heizung")>=0)farbe.heizung=NK_FARBEN[0];
  if(haupt.indexOf("wasser")>=0)farbe.wasser=NK_FARBEN[1];
  haupt.forEach(function(k){if(!farbe[k])farbe[k]=frei.shift()||"--muted-2";});
  return {haupt:haupt,farbe:farbe,rest:reihe.length>6};
}
function nkSaeulen(liste){
  var l=liste.slice(-6),g=nkGruppen(l),W=360,H=210,L=42,B=30,T=18,R=6;
  var werte=l.map(function(n){var k=nkKat(n),f=nkFaktor(n),seg=g.haupt.map(function(x){return (k[x]||0)*f;});
    var rest=Object.keys(k).filter(function(x){return g.haupt.indexOf(x)<0;}).reduce(function(s,x){return s+k[x]*f;},0);
    seg.push(rest);return seg;});
  var max=Math.max.apply(null,werte.map(function(s){return s.reduce(function(a,b){return a+b;},0);}).concat([1]));
  var schritt=Math.pow(10,Math.floor(Math.log(max)/Math.LN10)),top=Math.ceil(max/schritt)*schritt;
  if(top/schritt<3)schritt/=2;
  var bw=Math.min(40,(W-L-R)/l.length*0.56),svg='';
  for(var y=0;y<=top+0.001;y+=schritt){
    var py=H-B-(y/top)*(H-B-T);
    svg+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+py+'" y2="'+py+'" class="nkgrid"/><text x="'+(L-6)+'" y="'+(py+4)+'" class="nkax" text-anchor="end">'+esc(eur0(y))+'</text>';
  }
  l.forEach(function(n,i){
    var cx=L+(i+0.5)*(W-L-R)/l.length,yy=H-B,summe=0;
    werte[i].forEach(function(v,j){
      if(v<=0)return;summe+=v;
      var hgt=v/top*(H-B-T),farbe=j<g.haupt.length?g.farbe[g.haupt[j]]:"--muted-2";
      svg+='<rect x="'+(cx-bw/2)+'" y="'+(yy-hgt)+'" width="'+bw+'" height="'+Math.max(0,hgt-1)+'" rx="3" style="fill:var('+farbe+')"/>';
      yy-=hgt;
    });
    svg+='<text x="'+cx+'" y="'+(yy-5)+'" class="nkwert" text-anchor="middle">'+esc(eur0(summe))+(nkVoll(n)?"":"*")+'</text>'+
      '<text x="'+cx+'" y="'+(H-B+18)+'" class="nkax" text-anchor="middle">'+esc(nkLabel(n))+'</text>';
  });
  var aria=l.map(function(n,i){return nkLabel(n)+": "+eur0(werte[i].reduce(function(a,b){return a+b;},0));}).join(", ");
  return '<div class="nkchart"><svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(t("Kosten je Zeitraum")+": "+aria)+'">'+svg+'</svg></div>'+
    '<div class="nkleg">'+g.haupt.map(function(k){return '<span><i style="background:var('+g.farbe[k]+')"></i>'+esc(t(NK_KAT[k].l))+'</span>';}).join("")+
      (g.rest?'<span><i style="background:var(--muted-2)"></i>'+t("Weitere")+'</span>':"")+'</div>'+
    (l.some(function(n){return !nkVoll(n);})?'<p class="hint" style="margin-top:6px">* '+t("auf 12 Monate hochgerechnet")+'</p>':"");
}
function nkLinie(liste){
  var l=liste.slice(-6).filter(function(n){return numOrNull(n.wohnflaeche)>0;});
  if(!l.length)return "";
  var W=360,H=160,L=34,B=26,T=18,R=44,pkt=l.map(function(n){return nkJeM2(nkSumme(n),n);});
  /* Achse mit Luft nach oben, damit die Wertbeschriftung nicht an die oberste Linie stößt */
  var roh=Math.max.apply(null,pkt.concat([NK_SPIEGEL.gesamt]))*1.18,schritt=roh<=2?0.5:(roh<=6?1:2);
  var max=Math.ceil(roh/schritt)*schritt,min=0,EIN=16;
  function py(v){return H-B-(v-min)/(max-min)*(H-B-T);}
  function px(i){return l.length===1?(L+(W-L-R)/2):L+EIN+i*(W-L-R-2*EIN)/(l.length-1);}
  var svg='',sy=py(NK_SPIEGEL.gesamt);
  for(var v=0;v<=max+1e-9;v+=schritt)svg+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+py(v)+'" y2="'+py(v)+'" class="nkgrid"/><text x="'+(L-6)+'" y="'+(py(v)+4)+'" class="nkax" text-anchor="end">'+esc(num(v,v%1?1:0))+' €</text>';
  svg+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+sy+'" y2="'+sy+'" class="nkspiegel"/><text x="'+(W-R+4)+'" y="'+(sy+4)+'" class="nkax">'+esc(t("Schnitt"))+'</text>';
  if(l.length>1)svg+='<polyline class="nklinie" points="'+pkt.map(function(v,i){return px(i)+","+py(v);}).join(" ")+'"/>';
  l.forEach(function(n,i){svg+='<circle cx="'+px(i)+'" cy="'+py(pkt[i])+'" r="4.5" class="nkpunkt"/>'+
    '<text x="'+px(i)+'" y="'+(py(pkt[i])-10)+'" class="nkwert" text-anchor="middle">'+esc(num(pkt[i],2))+'</text>'+
    '<text x="'+px(i)+'" y="'+(H-B+18)+'" class="nkax" text-anchor="middle">'+esc(nkLabel(n))+'</text>';});
  return '<div class="nkkopf"><b>'+t("Je m² und Monat")+'</b><span class="hint" style="margin:0">'+tf("gestrichelt: Schnitt {0} (Mieterbund)",eur(NK_SPIEGEL.gesamt))+'</span></div>'+
    '<div class="nkchart"><svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(t("Je m² und Monat")+": "+l.map(function(n,i){return nkLabel(n)+" "+num(pkt[i],2)+" €";}).join(", "))+'">'+svg+'</svg></div>';
}

/* ================= Ein Zeitraum ================= */
function nkDetail(n){
  var summe=nkSumme(n),erg=nkErgebnis(n),kat=nkKat(n),vor=nkVorgaenger(n,true),heiz=nkHeiz(n),c=nkMieteVertrag(n);
  var hinweise=nkPruefen(n),doks=DOCS.filter(function(d){return d.nk_id===n.id;}),st=nkSteuer(n);
  var vzVertrag=c?numOrNull((c.details||{}).nebenkosten):null,vzNeu=numOrNull(n.vorauszahlung_neu);
  var neueste=nkNeueste()&&nkNeueste().id===n.id;
  var gruppen={};nkPos(n).forEach(function(p){var k=nkKatVon(p);(gruppen[k]=gruppen[k]||[]).push(p);});
  return zurueck("#/nebenkosten",t("Nebenkosten"))+
    '<div class="top" style="margin-bottom:10px"><div style="min-width:0"><div class="greet">'+fmtDate(n.von)+' – '+fmtDate(n.bis)+(c?" · "+esc(c.anbieter||""):"")+'</div>'+
      '<h1 class="hh">'+tf("Nebenkosten {0}",nkLabel(n))+'</h1></div></div>'+
    sprungLeiste([["nk-pruef",t("Prüfung")],["nk-pos",t("Positionen")],nkHeizkosten(n)>0||Object.keys(heiz).length?["nk-heiz",t("Heizung")]:null,
      st.dienst+st.handwerk>0?["nk-steuer",t("Steuer")]:null,["nk-ang",t("Angaben")],["nk-dok",t("Dokumente")]])+
    '<div class="kpis nkkpi">'+
      '<div class="kpi"><div class="kl">'+t("Kosten")+'</div><div class="kv">'+(nkOhneWerte(n)?"–":eur(summe))+'</div>'+
        '<div class="ks">'+(nkJeM2(summe,n)!=null?eur(nkJeM2(summe,n))+" / m²·"+t("Monat"):"")+'</div></div>'+
      '<div class="kpi"><div class="kl">'+(erg!=null&&erg<0?t("Guthaben"):t("Nachzahlung"))+'</div><div class="kv">'+(erg!=null?eur(Math.abs(erg)):"–")+'</div>'+
        '<div class="ks">'+(n.vorauszahlungen!=null?tf("Vorauszahlungen {0}",eur(numOrNull(n.vorauszahlungen))):"")+'</div></div>'+
    '</div>'+
    (erg?'<div class="factions" style="margin:0 0 14px"><button class="btn '+(n.erledigt?"ghost":"")+'" data-a="nk-erledigt" data-id="'+n.id+'">'+
      (n.erledigt?ic("check")+' '+(erg>0?t("Bezahlt"):t("Erstattet"))+" · "+t("rückgängig"):ic("check")+' '+(erg>0?t("Als bezahlt markieren"):t("Als erstattet markieren")))+'</button></div>':"")+
    /* neue Vorauszahlung → Mietvertrag */
    (neueste&&c&&vzNeu!=null&&(vzVertrag==null||Math.abs(vzVertrag-vzNeu)>0.004)?
      '<div class="sug info" style="margin-bottom:14px"><span class="si">'+ic("link")+'</span><div class="sb2">'+
        '<div class="st">'+tf("Neue Vorauszahlung {0} im Monat",eur(vzNeu))+'</div>'+
        '<div class="sx">'+(vzVertrag!=null?tf("Im Mietvertrag stehen noch {0}.",eur(vzVertrag)):t("Im Mietvertrag ist noch keine Vorauszahlung eingetragen."))+'</div>'+
        '<div class="sa"><button class="btn sm" data-a="nk-vz" data-id="'+n.id+'">'+t("In den Mietvertrag übernehmen")+'</button></div></div></div>':"")+
    '<div class="sect" id="nk-pruef">'+t("Prüfung")+'</div>'+nkHinweisListe(hinweise,"d:"+n.id,n.id)+
    /* Positionen nach Kategorie */
    '<div class="sect" id="nk-pos">'+t("Positionen")+'</div><section class="card">'+
    (nkPos(n).length?Object.keys(NK_KAT).filter(function(k){return gruppen[k];}).map(function(k){
      var sp=nkSpiegel(k,n),jm=nkJeM2(kat[k],n),va=vor?(nkKat(vor)[k]||0):null;
      var d=va!=null&&va>0&&nkVergleichbarKat(k,n,vor)?nkDelta(kat[k]*nkFaktor(n),va*nkFaktor(vor)):null;
      return '<div class="nkgr"><div class="nkgk"><span>'+sym(NK_KAT[k].icon)+' '+esc(t(NK_KAT[k].l))+'</span><b>'+eur(kat[k])+'</b></div>'+
        '<div class="nkgm">'+(jm!=null?'<span>'+eur(jm)+' / m²</span>':"")+(sp&&jm!=null?'<span class="'+(jm>sp*1.5?"nkd hoch":"")+'">'+tf("Schnitt {0}",eur(sp))+'</span>':"")+
          (d!=null?'<span class="nkd '+(d>0.1?"hoch":(d<-0.05?"runter":""))+'">'+prozent(d)+' '+t("ggü. Vorjahr")+'</span>':"")+'</div>'+
        gruppen[k].map(function(p){
          return '<div class="nkpos"><span class="nkpb">'+esc(p.bez||t(NK_KAT[k].l))+
            (p.schluessel||p.anteil?'<span class="nkps">'+esc([p.schluessel?t(schluesselName(p.schluessel)):"",p.anteil||""].filter(Boolean).join(" · "))+
              (numOrNull(p.haus)?" · "+tf("Haus {0}",eur0(numOrNull(p.haus))):"")+'</span>':"")+'</span>'+
            (gruppen[k].length>1?'<span class="nkpw">'+eur(nkBetrag(p))+'</span>':"")+'</div>';
        }).join("")+'</div>';
    }).join("")+'<div class="nkgk nkges"><span>'+t("Gesamt")+'</span><b>'+eur(summe)+'</b></div>'
      :(doks.length?'<div class="factions" style="margin:0"><button class="btn" data-a="nk-lesen" data-id="'+n.id+'">'+ic("sparkles")+' '+t("Jetzt lesen")+'</button></div>'
        :'<p class="hint">'+t("Noch keine Positionen – über „Bearbeiten“ eintragen oder die Abrechnung auslesen lassen.")+'</p>'))+
    '</section>'+
    /* Heizung */
    (nkHeizkosten(n)>0||Object.keys(heiz).length?'<div class="sect" id="nk-heiz">'+t("Heizung & Warmwasser")+'</div><section class="card"><div class="kvl">'+
      kv(t("Heizkosten"),eur(nkHeizkosten(n)))+
      (heiz.energietraeger?kv(t("Energie"),esc(t(energieName(heiz.energietraeger)))):"")+
      (numOrNull(heiz.verbrauch)!=null?kv(t("Verbrauch"),esc(num(numOrNull(heiz.verbrauch),0)+" "+(heiz.einheit||""))):"")+
      (numOrNull(heiz.warmwasser_m3)!=null?kv(t("Warmwasser"),esc(num(numOrNull(heiz.warmwasser_m3),1))+" m³"):"")+
      (numOrNull(heiz.verbrauchsanteil_pct)!=null?kv(t("Nach Verbrauch"),esc(num(numOrNull(heiz.verbrauchsanteil_pct),0))+" %"):"")+
      kv(t("CO2-Aufteilung"),heiz.co2_ausgewiesen===true?(sym("check")+" "+[numOrNull(heiz.co2_stufe)?tf("Stufe {0}",num(numOrNull(heiz.co2_stufe),0)):"",numOrNull(heiz.co2_mieteranteil_pct)!=null?tf("dein Anteil {0} %",num(numOrNull(heiz.co2_mieteranteil_pct),0)):"",numOrNull(heiz.co2_kosten)!=null?eur(numOrNull(heiz.co2_kosten)):""].filter(Boolean).join(" · ")):
        (heiz.co2_ausgewiesen===false?sym("alert")+" "+t("fehlt"):t("unbekannt")))+
      kv(t("Monatliche Verbrauchsinfo"),heiz.uvi===true?sym("check")+" "+t("erhalten"):(heiz.uvi===false?sym("alert")+" "+t("nicht erhalten"):t("unbekannt")))+
      (heiz.messdienst?kv(t("Messdienst"),esc(heiz.messdienst)):"")+
      (nkFern(n)!=null?kv(t("Zähler fernablesbar"),t(nkFern(n)?"Ja":"Nein")):"")+
    '</div>'+(n.von>="2027-01-01"&&nkHeizkosten(n)>0&&nkFern(n)==null?
      '<div class="sug info" style="margin-top:12px"><span class="si">'+ic("info")+'</span><div class="sb2">'+
        '<div class="st">'+t("Kommt zum Ablesen noch jemand in die Wohnung?")+'</div>'+
        '<div class="sa"><button class="btn sm" type="button" data-a="nk-fern" data-id="'+n.id+'" data-v="nein">'+t("Ja")+'</button>'+
        '<button class="btn sm line" type="button" data-a="nk-fern" data-id="'+n.id+'" data-v="ja">'+t("Nein")+'</button></div></div></div>':"")+
    '</section>':"")+
    /* Steuer */
    (st.dienst+st.handwerk>0?'<div class="sect" id="nk-steuer">'+t("Steuer (§ 35a EStG)")+'</div><section class="card"><div class="kvl">'+
      kv(t("Haushaltsnahe Dienstleistungen"),eur(st.dienst))+kv(t("Handwerkerleistungen"),eur(st.handwerk))+
      kv(t("Ermäßigung bis zu"),'<b>'+eur(st.ermaessigung)+'</b>')+'</div>'+
      (st.geschaetzt?'<p class="hint">'+t("Nicht jede Position weist den Arbeitskostenanteil aus – dann ist hier der volle Betrag angesetzt. Den genauen Anteil nennt der Vermieter auf Nachfrage.")+'</p>':"")+'</section>':"")+
    /* Angaben */
    '<div class="sect" id="nk-ang">'+t("Angaben")+'</div><section class="card"><div class="kvl">'+
      kv(t("Zeitraum"),fmtDate(n.von)+" – "+fmtDate(n.bis)+(nkVoll(n)?"":" ("+tn(Math.round(nkMonate(n)),"{0} Monat","{0} Monate")+")"))+
      (n.erstellt_am?kv(t("Abrechnung vom"),fmtDate(n.erstellt_am)):"")+
      kv(t("Erhalten am"),n.zugang_am?fmtDate(n.zugang_am):'<span class="mut">'+t("fehlt")+'</span>')+
      (nkFristEinwand(n)?kv(t("Einwände bis"),fmtDate(nkFristEinwand(n))):"")+
      kv(t("Abrechnungsfrist"),fmtDate(nkFristAbrechnung(n)))+
      (numOrNull(n.wohnflaeche)?kv(t("Wohnfläche"),num(numOrNull(n.wohnflaeche),2)+" m²"):"")+
      (numOrNull(n.personen)?kv(t("Personen"),num(numOrNull(n.personen),0)):"")+
      (vzNeu!=null?kv(t("Neue Vorauszahlung"),eur(vzNeu)+" / "+t("Monat")):"")+
      (n.notiz?kv(t("Notizen"),esc(n.notiz)):"")+
    '</div></section>'+
    /* Dokumente */
    '<div class="sect" id="nk-dok">'+t("Dokumente")+'</div><section class="card">'+
      (doks.length?'<div class="dlist">'+doks.map(function(d){
        return blickZeile(d,"d-open",'<span class="di">'+sym("doc")+'</span><span class="db"><span class="dn">'+esc(docTitel(d))+'</span>'+
          '<span class="dm"><span>'+fmtDate(docDatum(d))+'</span>'+(d.seiten>1?'<span>'+tn(d.seiten,"{0} Seite","{0} Seiten")+'</span>':"")+'</span></span>');
      }).join("")+'</div>':'<p class="hint">'+t("Noch kein Dokument – etwa die Heizkostenabrechnung des Messdienstes dazulegen.")+'</p>')+
      nkHinzuKnoepfe(n.id)+
      (doks.length&&!nkOhneWerte(n)?'<div class="factions" style="margin-top:8px"><button class="btn ghost" data-a="nk-lesen" data-id="'+n.id+'">'+ic("sparkles")+' '+t("Alle Dokumente neu auslesen")+'</button></div>':"")+
    '</section>'+
    '<div class="factions" style="margin-top:20px">'+
      '<button class="btn" data-a="nk-edit" data-id="'+n.id+'">'+ic("pencil")+' '+t("Bearbeiten")+'</button>'+
      '<button class="btn ghost danger" data-a="nk-del" data-id="'+n.id+'">'+ic("trash")+' '+t("Abrechnung löschen")+'</button>'+
    '</div>';
}
function energieName(k){var e=NK_ENERGIE.find(function(x){return x[0]===k;});return e?e[1]:String(k||"");}

/* ================= Formular ================= */
var NK_FORM=null;   /* {id, docIds, vorlage, positionen, ki} */
function nkLeer(){var c=nkMieteVertrag(null),vor=nkNeueste();
  var von=vor?isoAusUTC(new Date(Date.parse(vor.bis+"T00:00:00Z")+864e5)):(todayISO().slice(0,4)-1)+"-01-01";
  return {contract_id:c?c.id:null,von:von,bis:addMonthsISO(von,12)<von?von:isoAusUTC(new Date(Date.parse(addMonthsISO(von,12)+"T00:00:00Z")-864e5)),
    zugang_am:todayISO(),wohnflaeche:vor?vor.wohnflaeche:(c&&(c.details||{}).flaeche)||null,personen:vor?vor.personen:null,positionen:[],heizung:{}};}
function nkFormular(id,vorlage,docIds){
  var n=id?nkById(id):null;
  var w=Object.assign({},n||nkLeer(),vorlage||{});
  /* Ältere Abrechnung nachgetragen: Sie kam nicht heute an – sonst hieße es zu Unrecht „kam verspätet“ (1.41.1) */
  if(!n&&!(vorlage&&vorlage.zugang_am)&&w.bis&&todayISO()>nkFristAbrechnung(w))w.zugang_am=null;
  NK_FORM={id:id||null,docIds:(docIds||[]).slice(),ki:(vorlage&&vorlage.ki)||null,
    positionen:JSON.parse(JSON.stringify(nkPos(w).length?nkPos(w):[{bez:"",kat:"grundsteuer",betrag:null}])),heizung:Object.assign({},w.heizung||{}),w:w};
  nkFormZeichnen();
}
function nkFormZeichnen(){
  var F=NK_FORM,w=F.w,h=F.heizung;
  var miete=CONTRACTS.filter(function(c){return c.art==="miete"||c.art==="garage";});
  var vOpts=[["",t("ohne Zuordnung")]].concat(miete.map(function(c){return [c.id,(c.anbieter||artInfo(c.art).label)+" · "+artInfo(c.art).label];}));
  var katOpts=Object.keys(NK_KAT).map(function(k){return [k,t(NK_KAT[k].l)];});
  var schlOpts=NK_SCHLUESSEL.map(function(s){return [s[0],t(s[1])];});
  var p35Opts=[["",t("nicht absetzbar")],["dienstleistung",t("Haushaltsnahe Dienstleistung")],["handwerk",t("Handwerkerleistung")]];
  var jn=[["",t("unbekannt")],["ja",t("ja")],["nein",t("nein")]];
  function jnWert(v){return v===true?"ja":(v===false?"nein":"");}
  openModal('<h2 class="mhead">'+(F.id?ic("pencil")+' '+t("Abrechnung bearbeiten"):sym("beleg_haus")+' '+t("Nebenkostenabrechnung"))+'</h2>'+
    (F.ki?'<div class="sug info" style="margin-bottom:12px"><span class="si">'+ic("sparkles")+'</span><div class="sb2"><div class="st">'+t("Von der KI gelesen – bitte prüfen")+'</div>'+
      '<div class="sx">'+esc(F.ki.hinweise||t("Gleich die Summen mit dem Papier vergleichen, dann speichern."))+'</div></div></div>':"")+
    '<form id="nkForm" novalidate>'+
      '<div class="two">'+fld(t("Zeitraum von"),inp("nk_von",w.von,"date"),true)+fld(t("bis"),inp("nk_bis",w.bis,"date"),true)+'</div>'+
      '<div class="two">'+fld(t("Abrechnung vom"),inp("nk_erstellt",w.erstellt_am||"","date"))+fld(t("Erhalten am"),inp("nk_zugang",w.zugang_am||"","date"))+'</div>'+
      (miete.length?fld(t("Mietvertrag"),sel("nk_vertrag",vOpts,w.contract_id||"")):"")+
      '<div class="two">'+fld(t("Wohnfläche (m²)"),inp("nk_flaeche",w.wohnflaeche,"number"))+fld(t("Personen"),inp("nk_personen",w.personen,"number"))+'</div>'+
      '<div class="mgrp">'+t("Ergebnis")+'</div>'+
      '<div class="two">'+fld(t("Vorauszahlungen im Zeitraum (€)"),inp("nk_vz",w.vorauszahlungen,"number"))+fld(t("Nachzahlung (+) / Guthaben (−) (€)"),inp("nk_erg",w.ergebnis,"number"))+'</div>'+
      fld(t("Neue Vorauszahlung je Monat (€)"),inp("nk_vzneu",w.vorauszahlung_neu,"number"))+
      '<div class="mgrp">'+t("Positionen")+' <span class="mut" id="nkSumme">'+eur(F.positionen.reduce(function(s,p){return s+(numOrNull(p.betrag)||0);},0))+'</span></div>'+
      '<div id="nkPosListe">'+F.positionen.map(function(p,i){
        return '<div class="nkp" data-i="'+i+'">'+
          '<div class="nkp1">'+inp("np_bez_"+i,p.bez||"","text",' placeholder="'+esc(t("Bezeichnung wie auf der Abrechnung"))+'" aria-label="'+esc(t("Bezeichnung wie auf der Abrechnung"))+'"')+
            '<button type="button" class="ibtn" data-a="nk-pos-weg" data-i="'+i+'" aria-label="'+esc(t("Position entfernen"))+'">'+ic("trash",18)+'</button></div>'+
          '<div class="two">'+nkBenannt(sel("np_kat_"+i,katOpts,NK_KAT[p.kat]?p.kat:"sonstige"),t("Kategorie"))+inp("np_betrag_"+i,p.betrag,"number",' placeholder="'+esc(t("Dein Anteil €"))+'" aria-label="'+esc(t("Dein Anteil €"))+'"')+'</div>'+
          '<details class="nkpm"'+(p.haus||p.schluessel||p.anteil||p.p35a?" open":"")+'><summary>'+t("Hauskosten, Schlüssel, Steuer")+'</summary>'+
            '<div class="two">'+inp("np_haus_"+i,p.haus,"number",' placeholder="'+esc(t("Hauskosten gesamt €"))+'" aria-label="'+esc(t("Hauskosten gesamt €"))+'"')+nkBenannt(sel("np_schl_"+i,schlOpts,p.schluessel||""),t("Verteilerschlüssel"))+'</div>'+
            inp("np_anteil_"+i,p.anteil||"","text",' placeholder="'+esc(t("Anteil wie gedruckt, z. B. 82,5 von 1.240 m²"))+'" aria-label="'+esc(t("Anteil wie gedruckt, z. B. 82,5 von 1.240 m²"))+'"')+
            '<div class="two">'+nkBenannt(sel("np_p35_"+i,p35Opts,p.p35a||""),t("Art nach § 35a"))+inp("np_p35b_"+i,p.p35a_betrag,"number",' placeholder="'+esc(t("davon Arbeitskosten €"))+'" aria-label="'+esc(t("davon Arbeitskosten €"))+'"')+'</div>'+
          '</details></div>';
      }).join("")+'</div>'+
      '<button type="button" class="btn ghost full" data-a="nk-pos-neu">'+ic("plus")+' '+t("Position hinzufügen")+'</button>'+
      '<div class="mgrp">'+t("Heizung & Warmwasser")+'</div>'+
      '<div class="two">'+fld(t("Energie"),sel("nh_energie",NK_ENERGIE.map(function(e){return [e[0],t(e[1])];}),h.energietraeger||""))+fld(t("Heizkosten (€)"),inp("nh_kosten",h.kosten,"number",' placeholder="'+esc(t("aus den Positionen"))+'"'))+'</div>'+
      '<div class="two">'+fld(t("Verbrauch"),inp("nh_verbrauch",h.verbrauch,"number"))+fld(t("Einheit"),inp("nh_einheit",h.einheit||"","text",' placeholder="kWh"'))+'</div>'+
      '<div class="two">'+fld(t("Nach Verbrauch (%)"),inp("nh_va",h.verbrauchsanteil_pct,"number",' placeholder="70"'))+fld(t("Warmwasser (m³)"),inp("nh_ww",h.warmwasser_m3,"number"))+'</div>'+
      '<div class="two">'+fld(t("Nach Verbrauch abgerechnet?"),sel("nh_vabh",jn,jnWert(h.verbrauchsabhaengig)))+fld(t("CO2-Aufteilung ausgewiesen?"),sel("nh_co2",jn,jnWert(h.co2_ausgewiesen)))+'</div>'+
      '<div class="two">'+fld(t("CO2 kg je m² und Jahr"),inp("nh_co2kg",h.co2_kg_m2,"number"))+fld(t("Dein CO2-Anteil (%)"),inp("nh_co2ma",h.co2_mieteranteil_pct,"number"))+'</div>'+
      '<div class="two">'+fld(t("Monatliche Verbrauchsinfo erhalten?"),sel("nh_uvi",jn,jnWert(h.uvi)))+fld(t("Zähler fernablesbar?"),sel("nh_fern",jn,jnWert(h.fernablesbar)))+'</div>'+
      fld(t("Notizen"),'<textarea class="inp" id="nk_notiz" rows="2">'+esc(w.notiz||"")+'</textarea>')+
      '<div class="factions"><button class="btn lg" type="submit">'+ic("check")+' '+t("Speichern")+'</button>'+
      '<button class="btn ghost" type="button" data-a="modal-close">'+t("Abbrechen")+'</button></div>'+
    '</form>');
}
/* Formular in den Zustand lesen (vor dem Hinzufügen/Entfernen von Positionen und beim Speichern) */
/* Auswahlfeld ohne sichtbare Beschriftung: Namen für Screenreader nachtragen */
function nkBenannt(html,name){return html.replace("<select ",'<select aria-label="'+esc(name)+'" ');}
function nkFormLesen(){
  var F=NK_FORM;if(!F)return null;
  F.positionen=F.positionen.map(function(p,i){
    if(!$("#np_bez_"+i))return p;
    return {bez:val("np_bez_"+i),kat:val("np_kat_"+i)||"sonstige",betrag:valNum("np_betrag_"+i),haus:valNum("np_haus_"+i),
      schluessel:val("np_schl_"+i)||null,anteil:val("np_anteil_"+i)||null,p35a:val("np_p35_"+i)||null,p35a_betrag:valNum("np_p35b_"+i)};
  });
  function jn(id){var v=val(id);return v==="ja"?true:(v==="nein"?false:null);}
  F.heizung={energietraeger:val("nh_energie")||null,kosten:valNum("nh_kosten"),verbrauch:valNum("nh_verbrauch"),einheit:val("nh_einheit")||null,
    verbrauchsanteil_pct:valNum("nh_va"),warmwasser_m3:valNum("nh_ww"),verbrauchsabhaengig:jn("nh_vabh"),co2_ausgewiesen:jn("nh_co2"),
    co2_kg_m2:valNum("nh_co2kg"),co2_mieteranteil_pct:valNum("nh_co2ma"),uvi:jn("nh_uvi"),fernablesbar:jn("nh_fern"),
    co2_stufe:F.heizung.co2_stufe||null,co2_kosten:F.heizung.co2_kosten==null?null:F.heizung.co2_kosten,messdienst:F.heizung.messdienst||null};
  F.w=Object.assign({},F.w,{von:val("nk_von"),bis:val("nk_bis"),erstellt_am:val("nk_erstellt")||null,zugang_am:val("nk_zugang")||null,
    contract_id:$("#nk_vertrag")?(val("nk_vertrag")||null):F.w.contract_id,wohnflaeche:valNum("nk_flaeche"),personen:valNum("nk_personen"),
    vorauszahlungen:valNum("nk_vz"),ergebnis:valNum("nk_erg"),vorauszahlung_neu:valNum("nk_vzneu"),notiz:val("nk_notiz")||null});
  return F;
}
function nkPosNeu(){var F=nkFormLesen();F.positionen.push({bez:"",kat:"sonstige",betrag:null});var y=$("#modalBox").scrollTop;nkFormZeichnen();$("#modalBox").scrollTop=y;
  var e=$("#np_bez_"+(F.positionen.length-1));if(e)e.focus();}
function nkPosWeg(i){var F=nkFormLesen();F.positionen.splice(i,1);var y=$("#modalBox").scrollTop;nkFormZeichnen();$("#modalBox").scrollTop=y;}
var NK_BUSY=false;
async function nkSpeichern(){
  if(NK_BUSY||!HH)return;
  var zahlen=["nk_flaeche","nk_personen","nk_vz","nk_erg","nk_vzneu","nh_kosten","nh_verbrauch","nh_va","nh_ww","nh_co2kg","nh_co2ma"];
  NK_FORM.positionen.forEach(function(p,i){zahlen.push("np_betrag_"+i,"np_haus_"+i,"np_p35b_"+i);});
  if(zahlFehlt(zahlen)){toast(t("Bitte eine Zahl eingeben, z. B. 9,90."),true);return;}
  var F=nkFormLesen(),w=F.w;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(w.von||"")||!/^\d{4}-\d{2}-\d{2}$/.test(w.bis||"")||w.bis<w.von){
    var e=$(!w.von?"#nk_von":"#nk_bis");if(e){e.classList.add("bad");e.focus();}
    toast(t("Bitte den Abrechnungszeitraum angeben (bis nach von)."),true);return;}
  var reihe=nkZeile(w,F.positionen,F.heizung,F.ki);
  /* Gleicher Zeitraum schon da → Korrektur ersetzt die Werte, Dokumente bleiben */
  var ziel=F.id,gleich=NK.find(function(x){return x.von===w.von&&x.bis===w.bis&&x.id!==F.id;});
  if(gleich){
    if(F.id){toast(t("Zwei Abrechnungen mit demselben Zeitraum – bitte zuerst die andere löschen."),true);return;}
    if(!await rueckfrage({titel:t("Als Korrektur übernehmen?"),text:tf("Für {0} gibt es schon eine Abrechnung. Die bisherigen Werte werden ersetzt, ihre Dokumente bleiben erhalten.",nkLabel(gleich)),ja:t("Als Korrektur übernehmen")}))return;
    ziel=gleich.id;reihe.erledigt=false;
  }
  NK_BUSY=true;
  try{
    var r=ziel?await sb.from("nk_abrechnungen").update(reihe).eq("id",ziel).select("id")
              :await sb.from("nk_abrechnungen").insert(reihe).select("id");
    geschrieben(r,t("Es wurde nichts gespeichert – fehlende Berechtigung?"));
    var id=r.data[0].id;
    if(F.docIds.length){
      var dr=await sb.from("documents").update({nk_id:id,contract_id:reihe.contract_id,doc_type:"nebenkosten"}).in("id",F.docIds).select("id");
      if(dr.error)throw dr.error;
    }
    NK_FORM=null;closeModal(true);await ladeDaten();
    go("#/nebenkosten?id="+id);toastOk(t("Gespeichert"));
  }catch(x){toast(t("Speichern fehlgeschlagen")+": "+errMsg(x),true);}
  finally{NK_BUSY=false;}
}
async function nkLoeschen(id){
  var n=nkById(id);if(!n)return;
  if(!await rueckfrage({titel:tf("Abrechnung {0} löschen?",nkLabel(n)),text:t("Die Dokumente bleiben erhalten."),ja:t("Abrechnung löschen"),gefahr:true}))return;
  try{
    var r=await sb.from("nk_abrechnungen").delete().eq("id",id).select("id");
    geschrieben(r,t("Es wurde nichts gelöscht – fehlende Berechtigung?"));
    await ladeDaten();go("#/nebenkosten");toast(t("Abrechnung gelöscht"));
  }catch(x){toast(t("Löschen fehlgeschlagen")+": "+errMsg(x),true);}
}
async function nkErledigt(id){
  var n=nkById(id);if(!n)return;
  try{var r=await sb.from("nk_abrechnungen").update({erledigt:!n.erledigt}).eq("id",id).select("id");
    if(r.error)throw r.error;await ladeDaten();render();
    toast(n.erledigt?t("Wieder offen"):t("Als bezahlt markiert"),false,null,!n.erledigt);}
  catch(x){toast(t("Speichern fehlgeschlagen")+": "+errMsg(x),true);}
}
/* Neue Vorauszahlung in den Mietvertrag (Feld „Nebenkosten (€/Monat)“) */
async function nkVzUebernehmen(id){
  var n=nkById(id),c=n&&nkMieteVertrag(n);if(!c||n.vorauszahlung_neu==null)return;
  var det=Object.assign({},c.details||{});det.nebenkosten=numOrNull(n.vorauszahlung_neu);
  try{var r=await sb.from("contracts").update({details:det}).eq("id",c.id).select("id");
    geschrieben(r,t("Es wurde nichts geändert – fehlende Berechtigung?"));
    await ladeDaten();render();toastOk(t("Übernommen"));}
  catch(x){toast(t("Speichern fehlgeschlagen")+": "+errMsg(x),true);}
}

/* ================= Auslesen ================= */
/* Grenzen der KI je Durchgang (wie butler-extract: 20 Dateien bzw. Seiten, 20 Mio. Base64-Zeichen ≈ 14 MB) */
var NK_MAX_TEILE=20,NK_MAX_B64=19000000;
var NK_WAHL=null;      /* gewählte Dateien, bis feststeht: eine Abrechnung oder mehrere Jahre */
var NK_BERICHT=null;   /* Ergebnis „mehrere Jahre“: {zeilen:[{icon,name,text,nk?,doc?,vorschlag?}]} */
var NK_LAEUFT=false;
function nkB64(n){return Math.ceil((Number(n)||0)/3)*4;}
function nkIstPdf(f){return !!f&&(f.type==="application/pdf"||/\.pdf$/i.test(f.name||""));}
/* So viele Teile schickt ein abgelegtes Dokument an die KI (Scan-Seiten einzeln, PDF als Ganzes) */
function nkTeile(d){return 1+((d&&d.weitere_seiten)||[]).length;}
/* Was sich ohne Lesen prüfen lässt – vor dem ersten Hochladen. gesamt: alles geht in EINEN KI-Durchgang */
function nkVorpruefung(dateien,alt,gesamt){
  alt=alt||[];
  for(var i=0;i<dateien.length;i++){var f=dateien[i];
    if(!nkIstPdf(f)&&!/^image\//.test(f.type||""))return tf("„{0}“: nur PDF oder Foto.",f.name||t("Datei"));
    if(nkIstPdf(f)&&f.size>12*1024*1024)return tf("„{0}“ ist größer als 12 MB.",f.name||t("Datei"));
  }
  var teile=dateien.length+alt.reduce(function(s,d){return s+nkTeile(d);},0);
  if(teile>NK_MAX_TEILE)return tf(gesamt?"Höchstens {0} Dateien je Abrechnung.":"Höchstens {0} Dateien auf einmal.",NK_MAX_TEILE);
  if(gesamt){
    var b64=dateien.filter(nkIstPdf).reduce(function(s,f){return s+nkB64(f.size);},0)+alt.reduce(function(s,d){return s+nkB64(d.size_bytes);},0);
    if(b64>NK_MAX_B64)return t("Zusammen zu groß für einen Durchgang (höchstens etwa 14 MB) – bitte aufteilen.");
  }
  return null;
}
/* Datei vorbereiten: Fotos verkleinern, Prüfsumme über den Inhalt */
async function nkVorbereiten(f){
  var pdf=nkIstPdf(f),blob=pdf?f:await bildKlein(f);
  var bytes=new Uint8Array(await blob.arrayBuffer());
  return {name:(f.name||"nebenkosten").replace(/\.[^.]+$/,"")+(pdf?".pdf":".jpg"),mime:pdf?"application/pdf":"image/jpeg",bytes:bytes,hash:await inhaltHash(bytes)};
}
/* Dubletten über die Prüfsumme: doppelt in der Auswahl oder schon in einer Abrechnung → überspringen;
   schon abgelegt, aber noch ohne Abrechnung → dieses Dokument verwenden statt neu hochladen */
function nkDublettenPruefung(hash,gesehen,nkId){
  if(!hash)return null;
  if(gesehen[hash])return {weg:t("doppelt ausgewählt")};
  gesehen[hash]=1;
  var d=DOCS.find(function(x){return x.content_hash===hash;});if(!d)return null;
  if(d.nk_id){var n=nkById(d.nk_id);
    return {weg:d.nk_id===nkId?t("schon in dieser Abrechnung"):(n?tf("schon in Abrechnung {0}",nkLabel(n)):t("schon vorhanden")),nk:n?n.id:null};}
  return {doc:d};
}
async function nkAblegen(v,nkId,c,ohneKi){
  var pfad=neuerPfad(pfadName(v.name));
  var up=await hochladenMitWiederholung(pfad,v.bytes,v.mime);if(up.error)throw new Error(netzFehler(up.error));
  var ins=await sb.from("documents").insert({household_id:HH.id,filename:v.name,storage_path:pfad,mime_type:v.mime,size_bytes:v.bytes.length,
    doc_type:"nebenkosten",content_hash:v.hash,contract_id:c?c.id:null,nk_id:nkId||null,ohne_ki:!!ohneKi}).select("id").single();
  if(ins.error){await dateienWeg([pfad]);throw new Error(netzFehler(ins.error));}
  if(!ohneKi)nkaTextImHintergrund(ins.data.id,v);   /* für die Nebenkosten-Analyse; ohne KI holt sie den Text erst beim Start */
  return ins.data.id;
}
/* Dateien gewählt: erst die Wahl „Mit KI auslesen“ (wie beim Scanner, vorbelegt an; 1.35.0). An eine bestehende
   Abrechnung oder nur eine Datei → „Hochladen“; mehrere für eine neue → eine Abrechnung oder mehrere Jahre (nur mit KI) */
function nkDateienHochladen(dateien,nkId){
  dateien=Array.prototype.slice.call(dateien||[]);if(!dateien.length||!HH)return;
  if(NK_LAEUFT){toast(t("Es läuft bereits ein Import."),true);return;}
  var mehrere=!nkId&&dateien.length>1;
  if(mehrere){var fehler=nkVorpruefung(dateien,[],false);if(fehler){toast(fehler,true);return;}}
  NK_WAHL={dateien:dateien,nkId:nkId||null,ki:true};
  function wahl(k,icon,titel,unter){
    return '<button class="setupcat" data-a="nk-modus" data-k="'+k+'"><span>'+icon+'</span><span><b>'+titel+'</b><br><span class="mut" style="font-size:var(--fs2)">'+unter+'</span></span></button>';
  }
  openModal('<h2 class="mhead">'+tn(dateien.length,"{0} Datei","{0} Dateien")+'</h2>'+
    '<button class="sc-schalter nkki" data-a="nk-ki" role="switch" aria-checked="true">'+
      '<span class="sc-sw-txt"><b>'+t("Mit KI auslesen")+'</b><span id="nkKiTxt">'+nkKiText(true)+'</span></span>'+
      '<span class="sc-sw an"></span></button>'+
    (mehrere?'<div class="mlist">'+
      wahl("eine",sym("beleg_haus"),t("Eine Abrechnung"),t("Teile derselben Abrechnung, z. B. Heizkosten und Anlagen"))+
      wahl("jahre",sym("calendar"),t("Mehrere Jahre"),t("Jede Datei einzeln lesen und dem Zeitraum zuordnen")).replace("<button ",'<button id="nkJahre" ')+'</div>'+
      blattZu(t("Abbrechen"))
    :'<div class="factions"><button class="btn full" data-a="nk-modus" data-k="eine">'+ic("check")+' '+t("Hochladen")+'</button>'+
      '<button class="btn ghost full" data-a="modal-close">'+t("Abbrechen")+'</button></div>'));
}
function nkKiText(an){
  return esc(an?t("Liest jede Position der Abrechnung aus und macht den Text durchsuchbar."):t("Nur ablegen – Auslesen lässt sich später nachholen."));
}
/* Schalter umlegen: an Ort und Stelle, damit der Fokus bleibt; „Mehrere Jahre“ braucht die KI (Zeitraum lesen) */
function nkKiUmschalten(b){
  if(!NK_WAHL)return;
  var an=NK_WAHL.ki=!NK_WAHL.ki;
  b.setAttribute("aria-checked",an?"true":"false");
  var sw=b.querySelector(".sc-sw");if(sw)sw.classList.toggle("an",an);
  var tx=$("#nkKiTxt");if(tx)tx.innerHTML=nkKiText(an);
  var j=$("#nkJahre");if(j)j.hidden=!an;
}
function nkModus(k){
  var W=NK_WAHL;NK_WAHL=null;if(!W)return;
  closeModal(true);
  if(k==="jahre"&&W.ki)nkMehrereJahre(W.dateien);else nkEineAbrechnung(W.dateien,W.nkId,!W.ki);
}
/* Alle Dateien gehören zu EINER Abrechnung: Grenzen prüfen, Dubletten auslassen, ablegen, gemeinsam lesen.
   ohneKi: nur ablegen (ohne_ki, kein Volltext) und das Formular zum Eintragen öffnen */
async function nkEineAbrechnung(dateien,nkId,ohneKi){
  var c=nkMieteVertrag(nkId?nkById(nkId):null),alt=nkId?DOCS.filter(function(d){return d.nk_id===nkId;}):[];
  var fehler=nkVorpruefung(dateien,alt,true);
  if(fehler){toast(fehler,true);return;}
  NK_LAEUFT=true;
  var ids=[],weg=[],bereit=[],gesehen={},neu=0;
  try{
    nkArbeit(t("Dateien werden vorbereitet …"));
    for(var i=0;i<dateien.length;i++){
      var v=await nkVorbereiten(dateien[i]),dup=nkDublettenPruefung(v.hash,gesehen,nkId);
      if(dup&&dup.weg){weg.push("„"+v.name+"“ "+dup.weg);continue;}
      if(dup&&dup.doc){ids.push(dup.doc.id);continue;}
      bereit.push(v);
    }
    /* Fotos sind erst nach dem Verkleinern genau bekannt – deshalb jetzt noch einmal, aber vor dem Hochladen */
    var schon=DOCS.filter(function(d){return ids.indexOf(d.id)>=0;}).concat(alt);
    var b64=bereit.reduce(function(s,v){return s+nkB64(v.bytes.length);},0)+schon.reduce(function(s,d){return s+nkB64(d.size_bytes);},0);
    if(!ohneKi&&b64>NK_MAX_B64)throw hinweisFehler(t("Zusammen zu groß für einen Durchgang (höchstens etwa 14 MB) – bitte aufteilen."));
    if(bereit.length)nkArbeitText(t("Dateien werden abgelegt …"));
    for(var j=0;j<bereit.length;j++){ids.push(await nkAblegen(bereit[j],nkId,c,ohneKi));neu++;}
    if(neu)await ladeDaten();
  }catch(x){closeModal(true);toast(errMsg(x),true);if(neu)await ladeDaten();NK_LAEUFT=false;return;}
  NK_LAEUFT=false;
  if(!ids.length){closeModal(true);toast(weg.join(" · "));return;}
  if(weg.length)toast(tf("Übersprungen: {0}",weg.join(" · ")));
  if(ohneKi){closeModal(true);nkFormular(nkId||null,null,ids);return;}
  await nkAuslesen(ids,nkId||null,null);
}
function nkArbeit(txt){openModal('<div class="nkarbeit"><span class="spin"></span><p id="nkArbeitTxt">'+esc(txt)+'</p></div>');}
function nkArbeitText(txt){var e=$("#nkArbeitTxt");if(e)e.textContent=txt;else nkArbeit(txt);}
/* Dokumente als KI-Nutzlast (Scan-Seiten als Bilder, PDFs als Ganzes) */
async function nkNutzlast(ids){
  var dateien=[];
  for(var i=0;i<ids.length;i++){
    var d=dokById(ids[i]);if(!d)continue;
    if((d.weitere_seiten||[]).length||/^image\//.test(d.mime_type||"")){
      (await bilderDesDokuments(d)).forEach(function(b){dateien.push({data:bytesBase64(b),mime:"image/jpeg"});});
    }else{
      var dl=await sb.storage.from(BUCKET).download(d.storage_path);
      if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));
      dateien.push({data:bytesBase64(new Uint8Array(await dl.data.arrayBuffer())),mime:"application/pdf"});
    }
  }
  return dateien;
}
async function nkKiLesen(dateien){
  var summe=0;dateien.forEach(function(x){summe+=x.data.length;});
  if(!dateien.length)throw new Error(t("Kein Dokument zum Auslesen gefunden."));
  if(dateien.length>NK_MAX_TEILE||summe>NK_MAX_B64)throw hinweisFehler(t("Zu viele oder zu große Dateien für einen Durchgang – bitte einzeln ablegen."));
  var b=await edgeRuf(EDGE_EXTRACT,{modus:"nk",dateien:dateien,model:kiStufe(),lang:curLang});
  if(!b.abrechnung)throw hinweisFehler(t("Nichts erkannt."));
  return b;
}
/* Ein oder mehrere Dokumente (bei einer bestehenden Abrechnung: alle ihre Dokumente) gemeinsam lesen */
async function nkAuslesen(docIds,nkId,bilderVorab){
  var ids=docIds.slice();
  if(nkId)DOCS.forEach(function(d){if(d.nk_id===nkId&&ids.indexOf(d.id)<0)ids.push(d.id);});
  nkArbeit(t("All-Home liest die Abrechnung … (20–60 Sek.)"));
  try{
    var dateien=(bilderVorab&&bilderVorab.length&&ids.length===1)?bilderVorab.map(function(b){return {data:bytesBase64(b),mime:"image/jpeg"};}):await nkNutzlast(ids);
    var b=await nkKiLesen(dateien);
    /* Ohne KI abgelegt, jetzt gelesen: Merker weg (sonst zeigt das Dokument weiter „Ohne KI abgelegt“) */
    var warOhne=ids.filter(function(i){var d=dokById(i);return d&&d.ohne_ki;});
    if(warOhne.length){
      DOCS.forEach(function(d){if(warOhne.indexOf(d.id)>=0)d.ohne_ki=false;});
      nebenbei("Nebenkosten: KI-Merker",function(){return sb.from("documents").update({ohne_ki:false}).in("id",warOhne);});
    }
    closeModal(true);
    nkFormular(nkId,nkAusKi(b.abrechnung,b.modell),ids);
  }catch(x){
    closeModal(true);
    nkLeseFehler(x,ids,nkId);
  }
}
/* KI gesperrt (Guthaben, Tageslimit, Tagesbudget) – nochmal versuchen bringt heute nichts */
function nkKiGrund(x){return x&&x.code==="ki_guthaben"?t("KI-Guthaben aufgebraucht"):errMsg(x);}
function nkKiGesperrt(x){return !!x&&(x.code==="ki_guthaben"||x.code==="limit"||x.code==="budget"||x.code==="gesperrt");}
/* Auslesen ging nicht: Grund nennen. Die Dokumente sind abgelegt – später lesen oder gleich von Hand eintragen */
var NK_FEHLER=null;
function nkLeseFehler(x,ids,nkId){
  var gesperrt=nkKiGesperrt(x);
  NK_FEHLER={ids:ids,nkId:nkId};
  openModal('<h2 class="mhead">'+(gesperrt?t("KI gerade nicht verfügbar"):t("Auslesen fehlgeschlagen"))+'</h2>'+
    '<p>'+esc(x&&x.code==="ki_guthaben"?t("Das KI-Guthaben ist aufgebraucht."):errMsg(x))+'</p>'+
    '<p class="mut">'+(nkId&&!nkOhneWerte(nkById(nkId)||{})?t("Die Dokumente hängen an der Abrechnung."):t("Das Dokument ist abgelegt und wartet unter „Noch nicht erfasst“."))+'</p>'+
    '<div class="factions">'+(gesperrt?"":'<button class="btn" data-a="nk-fehler" data-k="nochmal">'+ic("sparkles")+' '+t("Erneut versuchen")+'</button>')+
      '<button class="btn'+(gesperrt?"":" ghost")+'" data-a="nk-fehler" data-k="spaeter">'+t("Später auslesen")+'</button>'+
      '<button class="btn ghost" data-a="nk-fehler" data-k="hand">'+ic("pencil")+' '+t("Von Hand eintragen")+'</button></div>');
}
function nkFehlerWahl(k){
  var F=NK_FEHLER;NK_FEHLER=null;closeModal(true);if(!F)return;
  if(k==="nochmal")nkAuslesen(F.ids,F.nkId,null);
  else if(k==="hand")nkFormular(F.nkId,null,F.ids);
  else render();
}

/* ---------- Mehrere Jahre auf einmal ----------
   Jede Datei einzeln lesen, nach Zeitraum bündeln, je Zeitraum eine Abrechnung. Mehrere Dateien desselben
   Zeitraums (Abrechnung + Heizkostenblatt) liest die KI danach gemeinsam, damit nichts doppelt zählt.
   Gibt es den Zeitraum schon, kommen die Dateien dazu – die erfassten Werte bleiben, wie sie sind. */
function nkGruppieren(posten){
  var nach={},gruppen=[],offen=[];
  posten.forEach(function(p){
    var v=p.vorschlag;
    if(!v||!v.von||!v.bis||v.bis<v.von||!nkPos(v).length){offen.push(p);return;}   /* ohne Positionen ist es keine Abrechnung */
    var k=v.von+"|"+v.bis;
    if(!nach[k]){nach[k]={von:v.von,bis:v.bis,posten:[]};gruppen.push(nach[k]);}
    nach[k].posten.push(p);
  });
  gruppen.sort(function(a,b){return a.von<b.von?-1:(a.von>b.von?1:0);});
  return {gruppen:gruppen,offen:offen};
}
/* Aus mehreren Einzel-Lesungen die vollständigste (meiste Positionen) */
function nkBesterVorschlag(posten){
  return posten.map(function(p){return p.vorschlag;}).filter(Boolean)
    .reduce(function(a,b){return !a||nkPos(b).length>nkPos(a).length?b:a;},null);
}
/* Datenbankzeile einer Abrechnung aus Formular- oder KI-Werten */
function nkZeile(w,positionen,heizung,ki){
  function z(v){return v==null||v===""?null:v;}
  var reihe={household_id:HH.id,contract_id:z(w.contract_id),von:w.von,bis:w.bis,erstellt_am:z(w.erstellt_am),zugang_am:z(w.zugang_am),
    wohnflaeche:z(w.wohnflaeche),personen:z(w.personen),vorauszahlungen:z(w.vorauszahlungen),vorauszahlung_neu:z(w.vorauszahlung_neu),ergebnis:z(w.ergebnis),
    positionen:(positionen||[]).filter(function(p){return p.bez||p.betrag!=null;}),heizung:heizung||{},notiz:z(w.notiz)};
  if(ki)reihe.ki=ki;
  return reihe;
}
function nkErgebnisText(erg){return erg==null?"":(erg<0?t("Guthaben")+" "+eur(-erg):t("Nachzahlung")+" "+eur(erg));}
async function nkMehrereJahre(dateien){
  if(!HH||NK_LAEUFT)return;
  NK_LAEUFT=true;
  var c=nkMieteVertrag(null),gesehen={},posten=[],kopf=[],fuss=[],kiAus=null,n=dateien.length;
  try{
    nkArbeit(tf("Datei {0} von {1} wird gelesen …",1,n));
    for(var i=0;i<n;i++){
      nkArbeitText(tf("Datei {0} von {1} wird gelesen …",i+1,n));
      var f=dateien[i],name=f.name||t("Datei");
      try{
        var v=await nkVorbereiten(f);name=v.name;
        var dup=nkDublettenPruefung(v.hash,gesehen,null);
        if(dup&&dup.weg){fuss.push({icon:"ueberspringen",name:name,text:dup.weg,nk:dup.nk||null});continue;}
        var p={id:dup&&dup.doc?dup.doc.id:await nkAblegen(v,null,c),name:name};
        if(kiAus)p.fehler=kiAus;
        else try{var b=await nkKiLesen([{data:bytesBase64(v.bytes),mime:v.mime}]);p.vorschlag=nkAusKi(b.abrechnung,b.modell);}
        catch(x){
          p.fehler=nkKiGrund(x);if(nkKiGesperrt(x))kiAus=p.fehler;
        }
        posten.push(p);
      }catch(x){fehlerMelden("Nebenkosten",x);fuss.push({icon:"alert",name:name,text:errMsg(x)});}
    }
    kopf=(await nkBuendeln(posten,kiAus,nkArbeitText)).zeilen;
  }catch(x){fehlerMelden("Nebenkosten",x);fuss.push({icon:"alert",name:t("Datei"),text:errMsg(x)});}
  finally{NK_LAEUFT=false;}
  NK_BERICHT={zeilen:kopf.concat(fuss)};
  closeModal(true);
  nkNach("#/nebenkosten",nkBerichtZeigen);
}
/* Gelesene Dokumente ({id,name,vorschlag|fehler}) nach Zeitraum bündeln und speichern: vorhandener Zeitraum → Dokumente dazu,
   neuer → Abrechnung anlegen (mehrere Dateien eines Zeitraums vorher gemeinsam lesen). melde(text): Fortschritt */
async function nkBuendeln(posten,kiAus,melde){
  var c=nkMieteVertrag(null),kopf=[];
  await ladeDaten();
  var g=nkGruppieren(posten);
  for(var k=0;k<g.gruppen.length;k++){
    var gr=g.gruppen[k],ids=gr.posten.map(function(p){return p.id;}),label=nkLabel(gr),notiz="";
    var vorschlag=nkBesterVorschlag(gr.posten),da=NK.find(function(x){return x.von===gr.von&&x.bis===gr.bis;});
    if(!da&&ids.length>1&&!kiAus){
      melde(tf("{0}: {1} Dateien werden gemeinsam gelesen …",label,ids.length));
      try{var gb=await nkKiLesen(await nkNutzlast(ids));vorschlag=Object.assign(nkAusKi(gb.abrechnung,gb.modell),{von:gr.von,bis:gr.bis});}
      catch(x){notiz=t("gemeinsam nicht lesbar – bitte prüfen");}
    }
    melde(t("Abrechnungen werden angelegt …"));
    try{
      var ziel=da?da.id:null;
      if(!da){
        var w=Object.assign({},nkLeer(),vorschlag,{von:gr.von,bis:gr.bis,zugang_am:null});
        var r=await sb.from("nk_abrechnungen").insert(nkZeile(w,nkPos(w),w.heizung,vorschlag.ki)).select("id");
        geschrieben(r,t("Es wurde nichts gespeichert – fehlende Berechtigung?"));
        ziel=r.data[0].id;
      }
      var dr=await sb.from("documents").update({nk_id:ziel,contract_id:da?da.contract_id:(c?c.id:null),doc_type:"nebenkosten"}).in("id",ids).select("id");
      if(dr.error)throw dr.error;
      kopf.push({icon:da?"klammer":"check",name:tf("Nebenkosten {0}",label),nk:ziel,
        text:da?t("an die vorhandene Abrechnung angehängt – Werte unverändert")
          :[eur(nkSumme(vorschlag)),nkErgebnisText(numOrNull(vorschlag.ergebnis)),ids.length>1?tn(ids.length,"{0} Datei","{0} Dateien"):"",notiz].filter(Boolean).join(" · ")});
    }catch(x){kopf.push({icon:"alert",name:tf("Nebenkosten {0}",label),text:t("Speichern fehlgeschlagen")+": "+errMsg(x)});}
  }
  g.offen.forEach(function(p){kopf.push({icon:"alert",name:p.name,text:p.fehler||(p.vorschlag&&p.vorschlag.von?t("keine Positionen erkannt"):t("Zeitraum nicht erkannt")),doc:p.id,vorschlag:p.vorschlag||null});});
  await ladeDaten();
  return {zeilen:kopf};
}
/* Schon abgelegte Dokumente als Nebenkosten erfassen: je Dokument lesen, dann bündeln */
async function nkDokumenteErfassen(ids,melde,kiAusVorher){
  var posten=[],kiAus=kiAusVorher||null;
  for(var i=0;i<ids.length;i++){
    var d=dokById(ids[i]);if(!d)continue;
    melde(ids.length>1?tf("Datei {0} von {1} wird gelesen …",i+1,ids.length):t("All-Home liest die Abrechnung … (20–60 Sek.)"));
    var p={id:d.id,name:docTitel(d)};
    if(kiAus)p.fehler=kiAus;
    else try{var b=await nkKiLesen(await nkNutzlast([d.id]));p.vorschlag=nkAusKi(b.abrechnung,b.modell);}
    catch(x){
      p.fehler=nkKiGrund(x);if(nkKiGesperrt(x))kiAus=p.fehler;
    }
    posten.push(p);
  }
  return nkBuendeln(posten,kiAus,melde);
}
/* Nach dem normalen Hochladen oder Scannen: eindeutige Nebenkostenabrechnungen gleich dem Zeitraum zuordnen */
async function nkNachUpload(ids,melde){
  var liste=(ids||[]).filter(function(id){var d=dokById(id);return d&&nkSicher(d);});
  if(!liste.length)return;
  try{await nkDokumenteErfassen(liste,melde);}catch(e){try{await ladeDaten();}catch(_e){}}
}
function nkZugeordnetMelden(nkId){var n=nkById(nkId);toastOk(tf("Zugeordnet: Nebenkosten {0}",n?nkLabel(n):""));}
/* „Noch nicht erfasst“ in einem Rutsch */
async function nkAlleErfassen(){
  var ids=nkOhneAbrechnung().map(function(d){return d.id;}),leer=nkLeerMitDok();
  if((!ids.length&&!leer.length)||NK_LAEUFT)return;
  NK_LAEUFT=true;nkArbeit(t("Dateien werden vorbereitet …"));
  var r={zeilen:[]};
  try{
    var a=leer.length?await nkLeereFuellen(leer,nkArbeitText):{zeilen:[],kiAus:null};
    r.zeilen=a.zeilen;
    if(ids.length)r.zeilen=r.zeilen.concat((await nkDokumenteErfassen(ids,nkArbeitText,a.kiAus)).zeilen);
  }catch(x){fehlerMelden("Nebenkosten",x);r.zeilen.push({icon:"alert",name:t("Datei"),text:errMsg(x)});}
  finally{NK_LAEUFT=false;}
  NK_BERICHT={zeilen:r.zeilen};closeModal(true);
  nkNach("#/nebenkosten",nkBerichtZeigen);
}
/* Abrechnungen ohne Positionen: ihre Dokumente lesen und die Werte eintragen (überschreibt nichts – es ist ja nichts da).
   Den Zeitraum nimmt All-Home aus dem Dokument, außer es gibt ihn schon (dann bleibt er und es kommt ein Hinweis). */
function nkUebernehmen(n,v){
  var w=Object.assign({},n);
  ["erstellt_am","wohnflaeche","personen","vorauszahlungen","vorauszahlung_neu","ergebnis"].forEach(function(k){if(w[k]==null&&v[k]!=null)w[k]=v[k];});
  var notiz="";
  if(v.von&&v.bis&&v.bis>=v.von&&(v.von!==n.von||v.bis!==n.bis)){
    var neu={von:v.von,bis:v.bis};
    if(NK.some(function(x){return x.id!==n.id&&x.von===v.von&&x.bis===v.bis;}))notiz=tf("laut Dokument {0} – gibt es schon, bitte prüfen",nkLabel(neu));
    else{notiz=tf("Zeitraum korrigiert: {0} → {1}",nkLabel(n),nkLabel(neu));w.von=v.von;w.bis=v.bis;}
  }
  return {w:w,notiz:notiz};
}
async function nkLeereFuellen(leer,melde){
  var kopf=[],kiAus=null;
  for(var i=0;i<leer.length;i++){
    var n=leer[i],name=tf("Nebenkosten {0}",nkLabel(n));
    if(kiAus){kopf.push({icon:"alert",name:name,text:kiAus,nk:n.id});continue;}
    melde(leer.length>1?tf("Abrechnung {0} von {1} wird gelesen …",i+1,leer.length):t("All-Home liest die Abrechnung … (20–60 Sek.)"));
    try{
      var ids=DOCS.filter(function(d){return d.nk_id===n.id;}).map(function(d){return d.id;});
      var b=await nkKiLesen(await nkNutzlast(ids)),v=nkAusKi(b.abrechnung,b.modell);
      if(!nkPos(v).length){kopf.push({icon:"alert",name:name,text:t("keine Positionen erkannt"),nk:n.id});continue;}
      var u=nkUebernehmen(n,v);
      var r=await sb.from("nk_abrechnungen").update(nkZeile(u.w,nkPos(v),v.heizung,v.ki)).eq("id",n.id).select("id");
      geschrieben(r,t("Es wurde nichts gespeichert – fehlende Berechtigung?"));
      n.von=u.w.von;n.bis=u.w.bis;   /* für die Zeitraum-Prüfung der nächsten */
      kopf.push({icon:"check",name:tf("Nebenkosten {0}",nkLabel(u.w)),nk:n.id,
        text:[eur(nkSumme(v)),nkErgebnisText(numOrNull(u.w.ergebnis)),u.notiz].filter(Boolean).join(" · ")});
    }catch(x){
      var f=x&&x.code==="ki_guthaben"?t("KI-Guthaben aufgebraucht"):errMsg(x);
      if(nkKiGesperrt(x))kiAus=f;
      kopf.push({icon:"alert",name:name,text:f,nk:n.id});
    }
  }
  await ladeDaten();
  return {zeilen:kopf,kiAus:kiAus};
}
function nkBerichtZeigen(){
  var B=NK_BERICHT;if(!B)return;
  openModal('<h2 class="mhead">'+t("Nebenkosten eingelesen")+'</h2><div class="dlist">'+B.zeilen.map(function(z,i){
    return '<div class="drow3"><span class="di">'+sym(z.icon)+'</span><span class="db"><span class="dn">'+esc(z.name)+'</span>'+
      '<span class="dm"><span>'+esc(z.text)+'</span></span></span>'+
      (z.nk?'<a class="lnk" href="#/nebenkosten?id='+esc(z.nk)+'">'+t("öffnen")+'</a>':
        (z.doc?'<button class="lnk" data-a="'+(z.vorschlag?"nk-erfassen":"nk-aus-dok")+'" data-id="'+esc(z.doc)+'" data-i="'+i+'">'+t("erfassen")+'</button>':""))+'</div>';
  }).join("")+'</div>'+
  '<div class="factions"><button class="btn full" data-a="nk-bericht-fertig">'+t("Fertig")+'</button></div>');
}
function nkBerichtErfassen(i){
  var z=NK_BERICHT&&NK_BERICHT.zeilen[i];if(!z||!z.doc)return;
  nkFormular(null,z.vorschlag||null,[z.doc]);
}
/* Nebenkostenabrechnungen ohne Abrechnung (normal hochgeladen, abgebrochen, Zeitraum nicht erkannt, KI-Guthaben leer) */
function nkOhneAbrechnung(){return DOCS.filter(nkSicher);}
function nkOffenKarte(){
  var l=nkOhneAbrechnung(),leer=nkLeerMitDok(),zahl=l.length+leer.length;if(!zahl)return "";
  return '<div class="sect">'+t("Noch nicht erfasst")+'</div><section class="card"><div class="dlist">'+leer.map(function(n){
    return '<div class="drow3"><span class="di">'+sym("beleg_haus")+'</span><span class="db"><span class="dn">'+esc(tf("Nebenkosten {0}",nkLabel(n)))+'</span>'+
      '<span class="dm"><span>'+t("noch ohne Positionen")+'</span></span></span>'+
      '<button class="lnk" data-a="nk-lesen" data-id="'+n.id+'">'+t("auslesen")+'</button></div>';
  }).join("")+l.map(function(d){
    return '<div class="drow3"><span class="di">'+sym("doc")+'</span><span class="db"><span class="dn">'+esc(docTitel(d))+'</span>'+
      '<span class="dm"><span>'+fmtDate(docDatum(d))+'</span></span></span>'+
      '<button class="lnk" data-a="nk-aus-dok" data-id="'+d.id+'">'+t("erfassen")+'</button></div>';
  }).join("")+'</div>'+
    '<div class="factions" style="margin-top:12px"><button class="btn" data-a="nk-alle">'+ic("sparkles")+' '+tn(zahl,"Automatisch erfassen","Alle {0} automatisch erfassen")+'</button></div></section>';
}
/* KI-Antwort → Formularwerte (nur gültige Codes, Zahlen als Zahl) */
function nkAusKi(a,modell){
  function z(v){return numOrNull(v);}
  function d(v){return /^\d{4}-\d{2}-\d{2}$/.test(String(v||""))?String(v):null;}
  function jn(v){return v===true?true:(v===false?false:null);}
  var h=a.heizung||{};
  var schl={};NK_SCHLUESSEL.forEach(function(s){if(s[0])schl[s[0]]=1;});
  var v={positionen:(Array.isArray(a.positionen)?a.positionen:[]).map(function(p){
      return {bez:String(p.bezeichnung||"").slice(0,120),kat:NK_KAT[p.kategorie]?p.kategorie:"sonstige",betrag:z(p.betrag),haus:z(p.hauskosten),
        schluessel:schl[p.schluessel]?p.schluessel:null,anteil:p.anteilText?String(p.anteilText).slice(0,80):null,
        p35a:(p.p35a==="dienstleistung"||p.p35a==="handwerk")?p.p35a:null,p35a_betrag:z(p.p35aBetrag)};
    }).filter(function(p){return p.bez||p.betrag!=null;}),
    heizung:{energietraeger:NK_ENERGIE.some(function(e){return e[0]&&e[0]===h.energietraeger;})?h.energietraeger:null,kosten:z(h.kosten),
      verbrauch:z(h.verbrauch),einheit:h.verbrauchEinheit?String(h.verbrauchEinheit).slice(0,20):null,verbrauchsanteil_pct:z(h.verbrauchsanteilProzent),warmwasser_m3:z(h.warmwasserM3),
      verbrauchsabhaengig:jn(h.verbrauchsabhaengig),co2_ausgewiesen:jn(h.co2Ausgewiesen),co2_kg_m2:z(h.co2KgProM2),co2_stufe:z(h.co2Stufe),
      co2_mieteranteil_pct:z(h.co2MieteranteilProzent),co2_kosten:z(h.co2KostenMieter),uvi:jn(h.verbrauchsinfoErhalten),fernablesbar:jn(h.fernablesbar),
      messdienst:h.messdienst?String(h.messdienst).slice(0,60):null},
    ki:{modell:modell||null,am:new Date().toISOString(),hinweise:a.hinweise?String(a.hinweise).slice(0,400):"",vermieter:a.vermieter?String(a.vermieter).slice(0,120):null}};
  if(d(a.zeitraumVon))v.von=d(a.zeitraumVon);
  if(d(a.zeitraumBis))v.bis=d(a.zeitraumBis);
  if(d(a.erstelltAm))v.erstellt_am=d(a.erstelltAm);
  ["wohnflaeche","personen","vorauszahlungen","ergebnis"].forEach(function(k){if(z(a[k])!=null)v[k]=z(a[k]);});
  if(z(a.vorauszahlungNeu)!=null)v.vorauszahlung_neu=z(a.vorauszahlungNeu);
  return v;
}
/* Sieht das Dokument nach einer Nebenkostenabrechnung aus? Titel dürfen das Wort einfach nennen,
   die Zusammenfassung nur mit „Abrechnung“ – sonst wäre jeder Mietvertrag mit „Nebenkostenvorauszahlung“ verdächtig.
   Die Art „Miete“ schließt nichts aus – die KI ordnet auch Nebenkostenabrechnungen der Miete zu. */
var NK_ABRECHNUNG=/nebenkostenabrechnung|betriebskostenabrechnung|heizkostenabrechnung|(neben|betriebs|heiz)kosten (jahres)?abrechnung|abrechnung (der |ueber die )?(neben|betriebs|heiz)kosten/;
/* Eindeutig: Titel oder Produkt nennen die Abrechnung (oder schon als Nebenkosten abgelegt) – nur dann ordnet All-Home selbst zu */
function nkSicher(d){
  if(!d||d.nk_id||istMed(d))return false;
  var ext=d.extracted||{};
  if(ext.docType==="vertrag")return false;
  if(d.doc_type==="nebenkosten")return true;
  var titel=artText([d.titel,ext.titel,ext.produkt].filter(Boolean).join(" "));
  return NK_ABRECHNUNG.test(titel)||(/nebenkost|betriebskost|heizkost/.test(titel)&&!/mietvertrag|vorauszahlung|mieterhoehung/.test(titel));
}
function nkVerdacht(d){
  if(!d||d.nk_id||istMed(d))return false;
  var ext=d.extracted||{};
  if(ext.docType==="vertrag")return false;
  return nkSicher(d)||NK_ABRECHNUNG.test(artText(ext.zusammenfassung));
}

/* ================= Steuerübersicht (CSV) ================= */
/* Eine CSV-Zelle: Text, der mit = + - @ beginnt, würde Excel als Formel ausführen → mit ' entschärfen (reine Zahlen bleiben) */
function nkCsvZelle(v){var s=String(v==null?"":v);if(/^[=+\-@\t\r]/.test(s)&&!/^-?\d+([.,]\d+)?$/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function nkCsv(){
  var z=nkCsvZelle;
  function geld(v){return v==null?"":Number(v).toFixed(2).replace(".",",");}
  var zeilen=[[t("Zeitraum"),t("Position"),t("Kategorie"),t("Art nach § 35a"),t("Betrag"),t("davon Arbeitskosten"),t("Ermäßigung 20 %")]];
  nkSortiert().forEach(function(n){
    nkPos(n).forEach(function(p){
      if(!p.p35a)return;
      var a=numOrNull(p.p35a_betrag);
      zeilen.push([nkLabel(n),p.bez||"",t(NK_KAT[nkKatVon(p)].l),p.p35a==="handwerk"?t("Handwerkerleistung"):t("Haushaltsnahe Dienstleistung"),
        geld(nkBetrag(p)),geld(a),geld((a!=null?a:nkBetrag(p))*0.2)]);
    });
  });
  if(zeilen.length<2){toast(t("Keine steuerlich absetzbaren Positionen erfasst."),true);return;}
  var csv="﻿"+zeilen.map(function(r){return r.map(z).join(";");}).join("\r\n");
  lade(new Blob([csv],{type:"text/csv;charset=utf-8"}),"nebenkosten-steuer.csv");
}

/* ================= Einbindung: Fristen, Zu erledigen, Kosten ================= */
/* Nach dem Auszug kommt nichts mehr, sobald die Abrechnung mit dem letzten Wohntag da ist (1.36.0) */
function nkNichtsMehr(neu){
  var c=nkMieteVertrag(neu);if(!c||(c.status!=="gekuendigt"&&c.status!=="beendet"))return false;
  var aus=isoOderNull(c.gekuendigt_zum);
  return aus?neu.bis>=aus:c.status==="beendet";
}
function nkTermine(){
  var raus=[],neu=nkNeueste(),heute=todayISO();if(!neu)return raus;
  var e=nkFristEinwand(neu);
  if(e&&e>=heute)raus.push({days:daysUntil(e),level:ampel(daysUntil(e)),icon:"beleg_haus",titel:tf("Nebenkosten {0}",nkLabel(neu)),
    text:t("Ende der Einwendungsfrist")+" · "+fmtDate(e),href:"#/nebenkosten?id="+neu.id});
  /* nächste Abrechnung: Zeitraum endet 12 Monate nach dem letzten, der Vermieter hat 12 Monate Zeit */
  var naechstesEnde=addMonthsISO(neu.bis,12),spaetestens=addMonthsISO(naechstesEnde,12);
  if(naechstesEnde<heute&&!nkNichtsMehr(neu))raus.push({days:daysUntil(spaetestens),level:daysUntil(spaetestens)<0?"red":"gray",icon:"beleg_haus",
    titel:t("Nächste Nebenkostenabrechnung"),text:t("Muss spätestens kommen")+" · "+fmtDate(spaetestens),href:"#/nebenkosten"});
  return raus;
}
/* Zu erledigen (1.26.0): je Abrechnung ein Eintrag – Nachzahlung, Auffälligkeiten und Einwendungsfrist zusammen.
   Früher je Person Weggeklicktes (nk:…, nkzahl:…, nkeinwand:…) bleibt weg. */
function nkAufgaben(){
  if(TEIL_FEHLT.nk)return [];
  var v=[],neu=nkNeueste(),heute=todayISO(),offen=nkOhneAbrechnung().concat(nkLeerMitDok());
  if(offen.length)v.push({key:"nkoffen:"+offen.length,ev:"nk:offen",level:"gray",
    titel:tn(offen.length,"{0} Nebenkostenabrechnung noch nicht erfasst","{0} Nebenkostenabrechnungen noch nicht erfasst"),
    href:"#/nebenkosten"});
  if(!neu)return v;
  var bad=nkAuffaellig(neu),erg=nkErgebnis(neu),e=nkFristEinwand(neu);
  var badIds=bad.map(function(x){return String(x.id).split(":").slice(1).join(":");}).sort();
  if(bad.length&&nkVorschlagWeg(neu.id,badIds))bad=[];
  var zahl=erg!=null&&erg>0&&!neu.erledigt&&!istWeg("nkzahl:"+neu.id);
  var einw=(bad.length&&e&&e>=heute&&!istWeg("nkeinwand:"+neu.id))?e:null;
  if(bad.length||zahl){
    var sum=bad.reduce(function(s,x){return s+(x.betrag||0);},0),teile=[];
    if(zahl)teile.push(tf("Nachzahlung {0} offen",eur(erg)));
    if(bad.length)teile.push(tn(bad.length,"{0} Auffälligkeit","{0} Auffälligkeiten")+(sum>0?" ("+tf("bis zu {0}",eur(sum))+")":""));
    if(einw)teile.push(tf("Einwände bis {0}",fmtDate(einw)));
    v.push({key:"nkab:"+neu.id,keys:["nkeinwand:"+neu.id],ev:"nk:"+neu.id,
      datum:einw&&daysUntil(einw)<=60?einw:null,level:bad.length?"red":"amber",
      titel:tf("Nebenkosten {0}",nkLabel(neu)),text:teile.join(" · "),betrag:zahl?erg:null,href:"#/nebenkosten?id="+neu.id});
  }
  var spaet=addMonthsISO(addMonthsISO(neu.bis,12),12);
  if(spaet<heute&&!nkNichtsMehr(neu)&&!NK.some(function(n){return n.von>neu.bis;}))v.push({key:"nkfehlt:"+neu.bis,ev:"nk:fehlt",level:"gray",
    titel:t("Nebenkostenabrechnung überfällig"),text:tf("Hätte bis {0} kommen müssen",fmtDate(spaet)),href:"#/nebenkosten"});
  var c=nkMieteVertrag(neu),vz=numOrNull(neu.vorauszahlung_neu);
  if(c&&vz!=null&&numOrNull((c.details||{}).nebenkosten)!==vz)v.push({key:"nkvz:"+neu.id+":"+vz,ev:"nk:"+neu.id+":vz",level:"gray",
    titel:tf("Neue Vorauszahlung {0}",eur(vz)),text:t("In den Mietvertrag übernehmen"),href:"#/nebenkosten?id="+neu.id});
  return v;
}
/* Vorauszahlung aus den Mietverträgen (Feld „Nebenkosten (€/Monat)“) */
function nkVorauszahlungMonat(liste){
  return (liste||CONTRACTS).filter(function(c){return istMiete(c.art)&&zaehltJetzt(c);})
    .reduce(function(s,c){return s+(numOrNull((c.details||{}).nebenkosten)||0);},0);
}
/* Kurzkarte am Mietvertrag */
function nkVertragKarte(c){
  if(c.art!=="miete"&&!NK.some(function(n){return n.contract_id===c.id;}))return "";
  var neu=nkNeueste();
  return '<div class="sect">'+t("Nebenkosten")+'</div><section class="card">'+
    (neu?'<a class="drow3" href="#/nebenkosten?von=vertrag"><span class="di">'+sym("beleg_haus")+'</span><span class="db"><span class="dn">'+tf("Nebenkosten {0}",nkLabel(neu))+' · '+eur(nkSumme(neu))+'</span>'+
      '<span class="dm"><span>'+tn(NK.length,"{0} Abrechnung","{0} Abrechnungen")+'</span>'+
      (nkErgebnis(neu)!=null?'<span>'+(nkErgebnis(neu)<0?t("Guthaben")+" "+eur(-nkErgebnis(neu)):t("Nachzahlung")+" "+eur(nkErgebnis(neu)))+'</span>':"")+
      (nkAuffaellig(neu).length?'<span class="pill warnp">'+tn(nkAuffaellig(neu).length,"{0} Auffälligkeit","{0} Auffälligkeiten")+'</span>':"")+'</span></span>'+
      '<span class="go">'+ic("right",16)+'</span></a>'
     :'<p class="hint" style="margin:0 0 4px">'+t("Jährliche Abrechnung ablegen – All-Home vergleicht die Jahre und prüft sie.")+'</p>'+nkHinzuKnoepfe())+
  '</section>';
}

/* ================= Nebenkosten-Heatmap: Kategorien × Jahre, aufklappbare Positionen, Zellen-Detail =================
   Abgestimmt mit dem User (18.10.2026): ersetzt „Kosten je Kategorie“; neueste 3/4/5 Zeiträume; Farbe = Veränderung
   zum Vorjahr (rot teurer, grün günstiger) oder Höhe; Werte € im Jahr (Teilzeitraum hochgerechnet, *) oder € je m² und
   Monat; je Zeile Verlaufslinie, Δ Vorjahr, Δ Zeitraum, Anteil; sortierbar; Positionen automatisch über die Jahre
   zusammengeführt (Schreibweise egal, gleiche Bezeichnung im Jahr addiert) und von Hand zusammenfassbar
   (household_setup.nk_gruppen), dazu Vorschläge für Positionen, die nie im selben Jahr vorkommen. */
var NKM={anzahl:5,farbe:"delta",wert:"jahr",sort:"betrag",offen:{},wahl:null,vorschlaege:[],matrix:null};
(function(){try{var s=JSON.parse(localStorage.getItem("ah_nkm")||"{}");
  if([3,4,5].indexOf(s.anzahl)>=0)NKM.anzahl=s.anzahl;
  if(s.farbe==="delta"||s.farbe==="hoehe")NKM.farbe=s.farbe;
  if(s.wert==="jahr"||s.wert==="m2")NKM.wert=s.wert;
  if(s.sort==="betrag"||s.sort==="anstieg")NKM.sort=s.sort;}catch(e){}})();
function nkmMerken(){try{localStorage.setItem("ah_nkm",JSON.stringify({anzahl:NKM.anzahl,farbe:NKM.farbe,wert:NKM.wert,sort:NKM.sort}));}catch(e){}}
/* ---------- Zusammenfassungen ---------- */
function nkGruppenDaten(){var g=SETUP&&SETUP.nk_gruppen;return (g&&typeof g==="object")?{g:Object.assign({},g.g||{}),nein:(g.nein||[]).slice()}:{g:{},nein:[]};}
function nkPosSchluessel(k,bez){return k+"|"+artText(bez).trim();}
function nkZeilenSchluessel(k,bez,gr){var s=nkPosSchluessel(k,bez),n=gr.g[s];return n?k+"|g:"+artText(n).trim():s;}
/* Angezeigter Name: Gruppenname bzw. die neueste gedruckte Bezeichnung */
function nkmName(P,gr){
  if(P.gruppe){var q=Object.keys(P.quellen)[0];return gr.g[q]||P.letzter||"";}
  return P.letzter||"";
}
/* ---------- Die Matrix (rein rechnerisch, prüfbar) ----------
   alle: Abrechnungen aufsteigend; liefert sichtbare Spalten + den Zeitraum davor (für Δ der ersten Spalte) */
function nkMatrix(alle,gr,anzahl){
  var sp=alle.slice(-anzahl),vor=alle.length>sp.length?alle[alle.length-sp.length-1]:null;
  var spX=(vor?[vor]:[]).concat(sp),o=vor?1:0,kats={};
  function leer(){return spX.map(function(){return null;});}
  spX.forEach(function(n,i){
    nkPos(n).forEach(function(p){
      var k=nkKatVon(p),b=nkBetrag(p),bez=p.bez||t(NK_KAT[k].l),key=nkZeilenSchluessel(k,bez,gr);
      var K=kats[k]||(kats[k]={key:"k:"+k,k:k,ebene:"kat",roh:leer(),pos:{}});
      K.roh[i]=(K.roh[i]||0)+b;
      var P=K.pos[key]||(K.pos[key]={key:key,k:k,ebene:"pos",gruppe:key.indexOf("|g:")>0,roh:leer(),teile:spX.map(function(){return [];}),quellen:{},letzter:null});
      P.roh[i]=(P.roh[i]||0)+b;P.teile[i].push(p);P.quellen[nkPosSchluessel(k,bez)]=bez;if(i>=o)P.letzter=bez;
    });
  });
  var liste=Object.keys(NK_KAT).filter(function(k){return kats[k]&&kats[k].roh.slice(o).some(function(v){return v!=null;});}).map(function(k){
    var K=kats[k];
    K.positionen=Object.keys(K.pos).map(function(x){return K.pos[x];}).filter(function(P){return P.roh.slice(o).some(function(v){return v!=null;});});
    K.positionen.forEach(function(P){if(!P.letzter)P.letzter=Object.keys(P.quellen).map(function(q){return P.quellen[q];})[0];P.name=nkmName(P,gr);});
    K.name=t(NK_KAT[k].l);
    return K;
  });
  return {spalten:spX,o:o,kats:liste};
}
/* Auf 12 Monate gerechnet (Vergleichsgröße) bzw. Anzeige-Wert je Modus */
function nkmJahr(roh,n){return roh==null?null:roh*nkFaktor(n);}
function nkmAnzeige(roh,n,wert){if(roh==null)return null;return wert==="m2"?nkJeM2(roh,n):roh*nkFaktor(n);}
/* Veränderung einer Zeile in Spalte i gegenüber i-1 (nur vergleichbare Zeiträume, Heizung beide fast ein Jahr) */
function nkmDelta(Z,M,i){
  if(i<1)return {d:null};
  var a=Z.roh[i-1],b=Z.roh[i],na=M.spalten[i-1],nb=M.spalten[i];
  if(b!=null&&a==null)return {d:null,neu:true};
  if(a==null||b==null)return {d:null};
  if(!nkVergleichbarKat(Z.k,na,nb))return {d:null,teil:true};
  return {d:nkDelta(nkmJahr(b,nb),nkmJahr(a,na)),diff:nkmJahr(b,nb)-nkmJahr(a,na)};
}
/* Δ über den sichtbaren Zeitraum: erste sichtbare Spalte mit Wert → letzte */
function nkmDeltaZeitraum(Z,M){
  var l=M.spalten.length-1,i0=-1;
  for(var i=M.o;i<l;i++){if(Z.roh[i]!=null){i0=i;break;}}
  if(i0<0||Z.roh[l]==null)return {d:null};
  if(!nkVergleichbarKat(Z.k,M.spalten[i0],M.spalten[l]))return {d:null};
  return {d:nkDelta(nkmJahr(Z.roh[l],M.spalten[l]),nkmJahr(Z.roh[i0],M.spalten[i0])),seit:nkLabel(M.spalten[i0])};
}
function nkmGesamtJahr(M,i){var n=M.spalten[i];return nkSumme(n)*nkFaktor(n);}
function nkmAnteil(Z,M){var l=M.spalten.length-1,g=nkmGesamtJahr(M,l),v=nkmJahr(Z.roh[l],M.spalten[l]);return (g>0&&v!=null)?v/g:null;}
function nkmSortieren(zeilen,M){
  var l=M.spalten.length-1;
  return zeilen.slice().sort(function(a,b){
    if(NKM.sort==="anstieg"){var da=nkmDeltaZeitraum(a,M).d,db=nkmDeltaZeitraum(b,M).d;
      if(da==null&&db==null)return 0;if(da==null)return 1;if(db==null)return -1;return db-da;}
    return (nkmJahr(b.roh[l],M.spalten[l])||0)-(nkmJahr(a.roh[l],M.spalten[l])||0);
  });
}
/* ---------- Vorschläge: Positionen einer Kategorie, die nie im selben Jahr vorkommen ---------- */
function nkmVorschlaegeFuer(K,M,gr){
  var zeilen=K.positionen,jahre={},aus=[];
  zeilen.forEach(function(P){jahre[P.key]=[];for(var i=M.o;i<M.spalten.length;i++)if(P.roh[i]!=null)jahre[P.key].push(i);});
  function getrennt(a,b){return !jahre[a].some(function(i){return jahre[b].indexOf(i)>=0;});}
  var kandidaten=zeilen.map(function(A){
    var mit=zeilen.filter(function(B){return B.key!==A.key&&getrennt(A.key,B.key);});
    return mit.length?[A].concat(mit):null;
  }).filter(Boolean).sort(function(x,y){return y.length-x.length;});
  kandidaten.forEach(function(s){
    var keys=s.map(function(P){return P.key;}).sort(),sig=K.k+":"+keys.join("+");
    /* abgelehnt: dieser Vorschlag und jede Teilmenge davon */
    if(gr.nein.some(function(nsig){var i=nsig.indexOf(":");if(nsig.slice(0,i)!==K.k)return false;var nk=nsig.slice(i+1).split("+");return keys.every(function(x){return nk.indexOf(x)>=0;});}))return;
    if(aus.some(function(v){return keys.every(function(x){return v.keys.indexOf(x)>=0;});}))return;
    aus.push({k:K.k,keys:keys,sig:sig,zeilen:s});
  });
  return aus.slice(0,2);
}
/* ---------- Darstellung ---------- */
function nkmFarbe(Z,M,i,max){
  if(NKM.farbe==="hoehe"){
    var v=nkmJahr(Z.roh[i],M.spalten[i]);if(v==null||!(max>0))return "";
    return "background:color-mix(in srgb,var(--nk7) "+Math.round(6+34*Math.min(1,v/max))+"%,transparent)";
  }
  var r=nkmDelta(Z,M,i);if(r.d==null||Math.abs(r.d)<0.02)return "";
  var st=Math.round(10+32*Math.min(1,Math.abs(r.d)/0.5));
  return "background:color-mix(in srgb,var("+(r.d>0?"--neg":"--pos")+") "+st+"%,transparent)";
}
function nkmZahl(v){if(v==null)return "–";return NKM.wert==="m2"?num(v,2):eur0(v);}
function nkmSpark(Z,M){
  var pkt=[];for(var i=M.o;i<M.spalten.length;i++){var v=nkmJahr(Z.roh[i],M.spalten[i]);pkt.push(v);}
  var da=pkt.filter(function(v){return v!=null;});if(da.length<2)return "";
  var mn=Math.min.apply(null,da),mx=Math.max.apply(null,da),W=56,H=18,sp=mx-mn||1;
  var linien=[],akt=[];
  pkt.forEach(function(v,j){
    if(v==null){if(akt.length>1)linien.push(akt);akt=[];return;}
    akt.push((pkt.length===1?W/2:j*W/(pkt.length-1)).toFixed(1)+","+(H-2-(v-mn)/sp*(H-4)).toFixed(1));
  });
  if(akt.length>1)linien.push(akt);
  return '<svg class="nkmspark" viewBox="0 0 '+W+' '+H+'" aria-hidden="true">'+linien.map(function(l){return '<polyline points="'+l.join(" ")+'"/>';}).join("")+'</svg>';
}
function nkmDeltaZelle(r){return '<td class="nkm-d nkd '+(r.d==null?"":(r.d>0.02?"hoch":(r.d<-0.02?"runter":"")))+'">'+(r.d==null?(r.neu?t("neu"):"–"):prozent(r.d))+'</td>';}
function nkmZeile(Z,M,max,zus){
  var l=M.spalten.length-1,anteil=nkmAnteil(Z,M),ist=Z.ebene==="kat",offen=ist&&NKM.offen[Z.k];
  var wahl=!ist&&NKM.wahl&&NKM.wahl.k===Z.k,an=wahl&&NKM.wahl.keys[Z.key];
  var kopf=ist
    ?'<button class="nkm-auf" data-a="nkm-kat" data-k="'+Z.k+'" aria-expanded="'+(offen?"true":"false")+'"><span class="nkm-pf">'+(offen?"▾":"▸")+'</span>'+sym(NK_KAT[Z.k].icon)+' '+esc(Z.name)+'</button>'
    :(wahl?(Z.gruppe?'<button class="nkm-tr" data-a="nkm-trennen" data-r="'+esc(Z.key)+'">'+ic("x",14)+' '+t("Trennen")+'</button>':'<button class="nkm-cb'+(an?" an":"")+'" data-a="nkm-wahl" data-r="'+esc(Z.key)+'" role="checkbox" aria-checked="'+(an?"true":"false")+'" aria-label="'+esc(Z.name)+'"><span class="nkm-box">'+(an?ic("check",14):"")+'</span></button>'):"")+
      '<span class="nkm-pn">'+(Z.gruppe?sym("link")+" ":"")+esc(Z.name)+'</span>';
  var zellen="";
  for(var i=M.o;i<=l;i++){
    var n=M.spalten[i],v=nkmAnzeige(Z.roh[i],n,NKM.wert);
    zellen+='<td class="nkm-z" style="'+nkmFarbe(Z,M,i,max)+'">'+(Z.roh[i]==null?'<span class="mut">–</span>':
      '<button data-a="nkm-zelle" data-r="'+esc(Z.key)+'" data-i="'+i+'">'+nkmZahl(v)+'</button>')+'</td>';
  }
  return '<tr class="'+(ist?"nkm-k":"nkm-p")+'"><th scope="row">'+kopf+'</th>'+zellen+
    '<td class="nkm-s">'+nkmSpark(Z,M)+'</td>'+nkmDeltaZelle(nkmDelta(Z,M,l))+nkmDeltaZelle(nkmDeltaZeitraum(Z,M))+
    '<td class="nkm-a">'+(anteil==null?"–":'<span class="nkm-bar"><i style="width:'+Math.round(Math.min(1,anteil)*100)+'%"></i></span>'+num(anteil*100,0)+' %')+'</td></tr>'+(zus||"");
}
function nkmOptionen(verfuegbar){
  function seg(o,werte,label){
    return '<div class="nkmseg" role="group" aria-label="'+esc(label)+'">'+werte.map(function(w){
      return '<button class="'+(NKM[o]===w[0]?"on":"")+'" data-a="nkm-opt" data-o="'+o+'" data-v="'+w[0]+'" aria-pressed="'+(NKM[o]===w[0]?"true":"false")+'">'+w[1]+'</button>';
    }).join("")+'</div>';
  }
  var jahre=[3,4,5].filter(function(z){return z<=Math.max(3,verfuegbar);}).map(function(z){return [z,tn(z,"{0} Jahr","{0} Jahre")];});
  return '<div class="nkmopt">'+
    (verfuegbar>3?seg("anzahl",jahre,t("Anzahl Jahre")):"")+
    seg("farbe",[["delta",t("Δ Vorjahr")],["hoehe",t("Höhe")]],t("Farbe"))+
    seg("wert",[["jahr",t("€ / Jahr")],["m2",t("€ / m²")]],t("Werte"))+
    seg("sort",[["betrag",t("Betrag")],["anstieg",t("Anstieg")]],t("Sortierung"))+
  '</div>';
}
function nkMatrixHtml(alle){
  var gr=nkGruppenDaten(),M=nkMatrix(alle,gr,Math.min(NKM.anzahl,alle.length));NKM.matrix=M;NKM.vorschlaege=[];
  var l=M.spalten.length-1,spalten=M.spalten.slice(M.o);
  if(!M.kats.length)return '<p class="hint">'+t("Noch keine Positionen – über „Bearbeiten“ eintragen oder die Abrechnung auslesen lassen.")+'</p>';
  /* Höhe: Kategorien und Positionen je für sich skaliert */
  var maxK=0,maxP=0;
  M.kats.forEach(function(K){for(var i=M.o;i<=l;i++){maxK=Math.max(maxK,nkmJahr(K.roh[i],M.spalten[i])||0);
    K.positionen.forEach(function(P){maxP=Math.max(maxP,nkmJahr(P.roh[i],M.spalten[i])||0);});}});
  var breite=spalten.length+5;
  var koerper=nkmSortieren(M.kats,M).map(function(K){
    var zus="";
    if(NKM.offen[K.k]){
      var vs=NKM.wahl&&NKM.wahl.k===K.k?[]:nkmVorschlaegeFuer(K,M,gr);
      zus=nkmSortieren(K.positionen,M).map(function(P){return nkmZeile(P,M,maxP);}).join("")+
        '<tr class="nkm-akt"><td colspan="'+breite+'"><div class="nkm-akt-in">'+
        vs.map(function(v){
          NKM.vorschlaege.push(v);var idx=NKM.vorschlaege.length-1;
          return '<div class="sug info nkm-vs"><span class="si">'+ic("link")+'</span><div class="sb2">'+
            '<div class="st">'+t("Vermutlich dieselbe Position")+'</div>'+
            '<div class="sx">'+esc(v.zeilen.map(function(P){return "„"+P.name+"“";}).join(" · "))+'</div>'+
            '<div class="sa"><button class="btn sm" data-a="nkm-vorschlag" data-i="'+idx+'">'+t("Zusammenfassen")+'</button>'+
            '<button class="btn sm ghost" data-a="nkm-nein" data-i="'+idx+'">'+t("Nein")+'</button></div></div></div>';
        }).join("")+
        (NKM.wahl&&NKM.wahl.k===K.k
          ?'<div class="factions"><button class="btn sm" data-a="nkm-zus"'+(Object.keys(NKM.wahl.keys).length>1?"":" disabled")+'>'+ic("link")+' '+
            tn(Object.keys(NKM.wahl.keys).length,"{0} zusammenfassen","{0} zusammenfassen")+'</button>'+
            '<button class="btn sm ghost" data-a="nkm-wahl-ende">'+t("Fertig")+'</button></div>'
          :(K.positionen.length>1?'<div class="factions"><button class="btn sm ghost" data-a="nkm-wahl-start" data-k="'+K.k+'">'+ic("link")+' '+t("Positionen zusammenfassen")+'</button></div>':""))+
        '</div></td></tr>';
    }
    return nkmZeile(K,M,maxK,zus);
  }).join("");
  function fuss(label,werte,klasse){
    return '<tr class="nkm-f '+(klasse||"")+'"><th scope="row">'+label+'</th>'+werte.map(function(w){return '<td>'+w+'</td>';}).join("")+'<td colspan="4"></td></tr>';
  }
  var teil=spalten.some(function(n){return !nkVoll(n);});
  var gesamt=spalten.map(function(n){return nkmZahl(NKM.wert==="m2"?nkJeM2(nkSumme(n),n):nkSumme(n)*nkFaktor(n));});
  var vz=spalten.map(function(n){var v=numOrNull(n.vorauszahlungen);return v==null?"–":eur0(v);});
  var erg=spalten.map(function(n){var e=nkErgebnis(n);return e==null?"–":'<span class="nkd '+(e>0?"hoch":(e<0?"runter":""))+'">'+(e>0?"+":(e<0?"−":""))+eur0(Math.abs(e))+'</span>';});
  var m2=spalten.map(function(n){var v=nkJeM2(nkSumme(n),n);return v==null?"–":'<span class="'+(v>NK_SPIEGEL.gesamt*1.15?"nkd hoch":"")+'">'+num(v,2)+'</span>';});
  return nkmOptionen(alle.length)+
    '<div class="nktab nkmbox"><table class="nkt nkm"><thead><tr><th>'+t("Kategorie")+'</th>'+spalten.map(function(n,j){return '<th'+(j===spalten.length-1?' data-j="neu"':"")+'>'+esc(nkLabel(n))+(nkVoll(n)?"":"*")+'</th>';}).join("")+
      '<th>'+t("Verlauf")+'</th><th>Δ '+t("Vorjahr")+'</th><th>'+esc(tf("Δ seit {0}",nkLabel(spalten[0])))+'</th><th>'+t("Anteil")+'</th></tr></thead>'+
    '<tbody>'+koerper+'</tbody><tfoot>'+
      fuss(t("Gesamt")+(teil?"*":""),gesamt,"nksum")+
      fuss(t("Vorauszahlungen"),vz)+
      fuss(t("Nachzahlung / Guthaben"),erg)+
      fuss(tf("€ je m² · Monat (Schnitt {0})",num(NK_SPIEGEL.gesamt,2)),m2)+
    '</tfoot></table></div>'+
    '<p class="hint nkm-leg">'+(NKM.farbe==="delta"?t("Rot: teurer als im Vorjahr · Grün: günstiger"):t("Je kräftiger, desto teurer"))+
      (NKM.wert==="m2"?" · "+t("€ je m² und Monat"):" · "+t("€ im Jahr"))+(teil?" · * "+t("auf 12 Monate hochgerechnet"):"")+'</p>';
}
/* ---------- Zellen-Detail ---------- */
function nkmZeileFinden(key){
  var M=NKM.matrix;if(!M)return null;
  for(var a=0;a<M.kats.length;a++){var K=M.kats[a];if(K.key===key)return K;
    for(var b=0;b<K.positionen.length;b++)if(K.positionen[b].key===key)return K.positionen[b];}
  return null;
}
function nkmHinweise(n,Z,M,i){
  var namen=[t(NK_KAT[Z.k].l)];
  if(Z.ebene==="pos")Z.teile[i].forEach(function(p){if(p.bez)namen.push(p.bez);});
  else Z.positionen.forEach(function(P){P.teile[i].forEach(function(p){if(p.bez)namen.push(p.bez);});});
  namen=namen.filter(function(x){return String(x).length>=5;}).map(function(x){return String(x).toLowerCase();});
  return nkPruefen(n).filter(function(h){
    if(h.art==="gut")return false;var s=(String(h.titel||"")+" "+String(h.text||"")).toLowerCase();
    return namen.some(function(x){return s.indexOf(x)>=0;});
  });
}
function nkmZelle(key,i){
  var M=NKM.matrix,Z=nkmZeileFinden(key);if(!Z||!M||Z.roh[i]==null)return;
  var n=M.spalten[i],roh=Z.roh[i],r=nkmDelta(Z,M,i),jm=nkJeM2(roh,n),sp=nkSpiegel(Z.k,n);
  var teile=Z.ebene==="pos"?Z.teile[i]:[].concat.apply([],Z.positionen.map(function(P){return P.teile[i];}));
  var vj=r.d!=null?((r.diff>0?"+":"−")+eur0(Math.abs(r.diff))+" ("+prozent(r.d)+")"):(r.neu?t("neu in diesem Jahr"):(r.teil?t("nicht vergleichbar (Teilzeitraum)"):"–"));
  var hw=nkmHinweise(n,Z,M,i);
  openModal('<h2 class="mhead">'+sym(NK_KAT[Z.k].icon)+' '+esc(Z.ebene==="kat"?Z.name:Z.name)+' · '+esc(nkLabel(n))+'</h2>'+
    '<section class="card"><div class="kvl">'+
      kv(t("Betrag"),eur(roh))+
      (!nkVoll(n)?kv(t("Auf 12 Monate"),eur(roh*nkFaktor(n))):"")+
      kv(t("Gegenüber Vorjahr"),'<span class="nkd '+(r.d==null?"":(r.d>0.02?"hoch":(r.d<-0.02?"runter":"")))+'">'+esc(vj)+'</span>')+
      (jm!=null?kv(t("Je m² und Monat"),eur(jm)+(sp?' · '+tf("Schnitt {0}",eur(sp))+(Z.ebene==="pos"?" ("+esc(t(NK_KAT[Z.k].l))+")":""):"")):"")+
    '</div></section>'+
    '<div class="sect">'+t("Wie auf der Abrechnung")+'</div><section class="card"><div class="dlist">'+teile.map(function(p){
      var info=[p.schluessel?t(schluesselName(p.schluessel)):"",p.anteil||"",numOrNull(p.haus)?tf("Haus {0}",eur0(numOrNull(p.haus))):""].filter(Boolean);
      return '<div class="drow3"><span class="db"><span class="dn">'+esc(p.bez||t(NK_KAT[nkKatVon(p)].l))+'</span>'+(info.length?'<span class="dm">'+info.map(function(x){return '<span>'+esc(x)+'</span>';}).join("")+'</span>':"")+'</span>'+
        '<span class="nkpw"><b>'+eur(nkBetrag(p))+'</b></span></div>';
    }).join("")+'</div></section>'+
    (hw.length?'<div class="sect">'+t("Prüfung")+'</div><div class="sugs">'+hw.map(nkHinweisHtml).join("")+'</div>':"")+
    '<div class="factions" style="margin-top:14px"><a class="btn" href="#/nebenkosten?id='+esc(n.id)+'">'+ic("right")+' '+tf("Abrechnung {0} öffnen",esc(nkLabel(n)))+'</a>'+
    '<button class="btn ghost" data-a="modal-close">'+t("Schließen")+'</button></div>');
}
/* ---------- Zusammenfassen / Trennen / Vorschläge ---------- */
async function nkmGruppenSpeichern(gr,meldung){
  var wert={g:gr.g,nein:gr.nein};
  try{
    var r=await sb.from("household_setup").update({nk_gruppen:wert}).eq("household_id",HH.id).select("household_id");
    if(r.error)throw r.error;
    if(!r.data||!r.data.length){
      var r2=await sb.from("household_setup").upsert({household_id:HH.id,arten:aktiveArten(),eingerichtet:!!(SETUP&&SETUP.eingerichtet),nk_gruppen:wert}).select("*").single();
      if(r2.error)throw r2.error;
    }
    SETUP=Object.assign({},SETUP||{},{nk_gruppen:wert});
    render();if(meldung)toastOk(meldung);
  }catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Alle Quell-Schlüssel der gewählten Zeilen bekommen den Gruppennamen */
function nkmGruppeSetzen(gr,zeilen,name){
  zeilen.forEach(function(P){Object.keys(P.quellen).forEach(function(q){gr.g[q]=name;});});
  return gr;
}
function nkmStandardName(zeilen){
  var M=NKM.matrix,best=null,bi=-1;
  zeilen.forEach(function(P){for(var i=M.spalten.length-1;i>=0;i--){if(P.teile[i]&&P.teile[i].length){if(i>bi){bi=i;best=P.teile[i][0].bez;}break;}}});
  return String(best||zeilen[0].name||"").replace(/\s*\([^)]*\)\s*$/,"").trim().slice(0,80);
}
function nkmZusammenfassenBlatt(){
  var w=NKM.wahl;if(!w)return;
  var zeilen=Object.keys(w.keys).map(nkmZeileFinden).filter(Boolean);if(zeilen.length<2)return;
  openModal('<h2 class="mhead">'+ic("link")+' '+t("Positionen zusammenfassen")+'</h2>'+
    '<p class="hint" style="margin:0 4px 12px">'+esc(zeilen.map(function(P){return "„"+P.name+"“";}).join(" · "))+'</p>'+
    fld(t("Name"),inp("nkm_name",nkmStandardName(zeilen),"text",' maxlength="80"'))+
    '<div class="factions"><button class="btn" data-a="nkm-zus-ok">'+ic("check")+' '+t("Zusammenfassen")+'</button>'+
    '<button class="btn ghost" data-a="modal-close">'+t("Abbrechen")+'</button></div>');
}
async function nkmZusammenfassen(){
  var w=NKM.wahl,name=String(val("nkm_name")||"").trim().slice(0,80);
  if(!w||!name){toast(t("Bitte einen Namen eingeben."),true);return;}
  var zeilen=Object.keys(w.keys).map(nkmZeileFinden).filter(Boolean);
  NKM.wahl=null;closeModal(true);
  await nkmGruppenSpeichern(nkmGruppeSetzen(nkGruppenDaten(),zeilen,name),tf("Zusammengefasst als „{0}“",name));
}
async function nkmTrennen(key){
  var Z=nkmZeileFinden(key);if(!Z||!Z.gruppe)return;
  var gr=nkGruppenDaten();Object.keys(Z.quellen).forEach(function(q){delete gr.g[q];});
  await nkmGruppenSpeichern(gr,t("Getrennt"));
}
async function nkmVorschlagAnnehmen(i){
  var v=NKM.vorschlaege[i];if(!v)return;
  var name=nkmStandardName(v.zeilen);
  await nkmGruppenSpeichern(nkmGruppeSetzen(nkGruppenDaten(),v.zeilen,name),tf("Zusammengefasst als „{0}“",name));
}
async function nkmVorschlagAblehnen(i){
  var v=NKM.vorschlaege[i];if(!v)return;
  var gr=nkGruppenDaten();if(gr.nein.indexOf(v.sig)<0)gr.nein.push(v.sig);
  await nkmGruppenSpeichern(gr,null);
}
/* Nach dem Zeichnen: Sichtbreite für die Aktionszeilen setzen und so scrollen, dass die neuesten Jahre zu sehen sind
   (beim Umschalten bleibt die Position, die man gerade hatte) */
function nkmNachZeichnen(){
  /* Feste erste Spalte: Tab-Ziele beim Seitwärts-Scrollen nicht darunter verstecken (1.34.0) */
  document.querySelectorAll(".nktab").forEach(function(b){var z=b.querySelector("th,td");if(z)b.style.scrollPaddingLeft=(z.offsetWidth+4)+"px";});
  var box=document.querySelector(".nkmbox");if(!box)return;
  box.style.setProperty("--nkm-w",box.clientWidth+"px");
  if(NKM.scrollX!=null){box.scrollLeft=NKM.scrollX;NKM.scrollX=null;return;}
  var th=box.querySelector('th[data-j="neu"]');if(!th)return;
  box.scrollLeft=Math.max(0,th.offsetLeft+th.offsetWidth+8-box.clientWidth);
}
function nkmNeuZeichnen(){var y=window.scrollY,box=document.querySelector(".nkmbox");NKM.scrollX=box?box.scrollLeft:null;render();window.scrollTo(0,y);}

/* ================= Freigabe neuer Konten =================
   Neue Konten starten „offen“: Die Datenbank zeigt ihnen nichts, bis der Superadmin sie freigibt –
   per Link aus der Benachrichtigungs-Mail (#/freigabe?t=…&a=…, geht auch ohne Anmeldung, der Link
   trägt ein Einmal-Token) oder unter Mehr › Registrierungen. Diese Seiten bleiben deutsch wie die Anmeldung. */
var FREIGABE=null;          /* "freigegeben" | "offen" | "gesperrt" | null (noch unbekannt) */
function freigabeFehlt(){return FREIGABE==="offen"||FREIGABE==="gesperrt";}
var IST_SUPERADMIN=false;
var REG=null;               /* Liste für den Superadmin: {zeilen, fehler, am, laedt} */
var FG=null;                /* Freigabe-Seite: {token, aktion, daten, fehler, ergebnis, laedt} */
var EDGE_FREIGABE="allhome-freigabe";

/* Eigener Status + Superadmin? Bei einem Technikfehler nicht aussperren – die Datenbank schützt ohnehin. */
async function ladeFreigabe(){
  FREIGABE=null;IST_SUPERADMIN=false;if(!me)return;
  try{var r=await sbPub.rpc("meine_freigabe");FREIGABE=(r&&!r.error&&r.data)?r.data:"freigegeben";}catch(e){FREIGABE="freigegeben";}
  if(FREIGABE!=="freigegeben")return;
  try{var s=await sbPub.rpc("ist_superadmin");IST_SUPERADMIN=!!(s&&!s.error&&s.data===true);}catch(e){}
  if(IST_SUPERADMIN){ladeRegistrierungen();ladeZentrale();}
}
function wartenHtml(){
  var gesperrt=FREIGABE==="gesperrt";
  return '<div class="auth"><div class="authc"><img class="logo" src="icon.svg?v=3" alt="">'+
    (gesperrt?'<h1>Konto gesperrt</h1>'+
      '<p>Dein Konto <b>'+esc((me&&me.email)||"")+'</b> ist gesperrt. Wende dich an den Administrator.</p>'
    :'<h1>Fast geschafft</h1>'+
      '<p>Dein Konto <b>'+esc((me&&me.email)||"")+'</b> wartet auf die Freigabe durch den Administrator. Sobald es freigegeben ist, kannst du All-Home und AllTrack nutzen.</p>')+
    '<div class="amsg" id="amsg"></div>'+
    '<button class="btn lg full" type="button" data-a="freigabe-pruefen">Erneut prüfen</button>'+
    '<div class="arow"><button type="button" class="lnk" data-a="logout">Abmelden</button></div>'+
  '</div></div>';
}
async function freigabePruefen(){
  await ladeFreigabe();
  if(freigabeFehlt()){authMsg(FREIGABE==="gesperrt"?"Das Konto ist weiterhin gesperrt.":"Noch nicht freigegeben – bitte später noch einmal.","err");return;}
  await starteSitzung();
}

/* ---------- Freigabe-Seite aus der Mail ---------- */
async function freigabeRuf(body){
  var r=await sb.functions.invoke(EDGE_FREIGABE,{body:body});
  if(r.error){
    var msg=null;
    try{if(r.error.context&&typeof r.error.context.json==="function"){var jb=await r.error.context.json();msg=jb&&jb.error;}}catch(e){}
    throw new Error(msg||errMsg(r.error));
  }
  var b=r.data||{};
  if(b.error)throw new Error(b.error);
  return b;
}
async function freigabeInfo(){
  try{var b=await freigabeRuf({modus:"info",token:FG.token});FG.daten=b.registrierung||null;if(!FG.daten)FG.fehler="Der Link ist ungültig.";}
  catch(e){FG.fehler=errMsg(e);}
  FG.laedt=false;if(route().name==="freigabe")render();
}
function fgName(d){return [d&&d.vorname,d&&d.nachname].filter(Boolean).join(" ")||"(ohne Namen)";}
function freigabeSeiteHtml(){
  var p=route().params;
  if(!FG||FG.token!==(p.t||"")){FG={token:p.t||"",aktion:p.a==="ablehnen"?"ablehnen":"freigeben",laedt:true};freigabeInfo();}
  var kopf='<div class="auth"><div class="authc"><img class="logo" src="icon.svg?v=3" alt=""><h1>Registrierung</h1>';
  var fuss='<div class="arow"><a class="lnk" href="#/start">Zu All-Home</a></div></div></div>';
  if(FG.laedt)return kopf+'<div class="abrbusy"><span class="spin"></span></div>'+fuss;
  if(FG.ergebnis){
    var e=FG.ergebnis;
    return kopf+'<p>'+(e.aktion==="freigeben"
      ?sym("check")+' <b>'+esc(fgName(e))+'</b> ist freigegeben und kann All-Home und AllTrack jetzt nutzen.'
      :'Die Registrierung von <b>'+esc(fgName(e))+'</b> ('+esc(e.email||"")+') ist abgelehnt, das Konto gelöscht.')+'</p>'+fuss;
  }
  if(FG.fehler)return kopf+'<p>'+esc(FG.fehler)+'</p><p class="hint">Offene Registrierungen findest du in All-Home unter Mehr › Zentrale.</p>'+fuss;
  var d=FG.daten,ab=FG.aktion==="ablehnen";
  return kopf+'<p>'+(ab?"Diese Registrierung ablehnen?":"Diese Registrierung freigeben?")+'</p>'+
    '<div class="kvl" style="text-align:left;margin:4px 0 18px">'+
      kv("Vorname",esc(d.vorname||"–"))+kv("Nachname",esc(d.nachname||"–"))+kv("E-Mail",esc(d.email||""))+
      kv("Registriert",esc(fmtDate(tsTag(d.angelegt_am))))+kv("Über",esc(d.app==="alltrack"?"AllTrack":(d.app==="all-home"?"All-Home":"–")))+
    '</div>'+
    '<div class="amsg" id="amsg"></div>'+
    '<button class="btn lg full'+(ab?" danger":"")+'" type="button" data-a="'+(ab?"fg-nein":"fg-ja")+'">'+(ab?"Ablehnen und Konto löschen":"Freigeben")+'</button>'+
    '<button class="btn full ghost" type="button" style="margin-top:10px" data-a="'+(ab?"fg-ja":"fg-nein")+'">'+(ab?"Doch freigeben":"Stattdessen ablehnen")+'</button>'+
    fuss;
}
async function freigabeEntscheiden(aktion){
  if(!FG||!FG.daten)return;
  if(aktion==="ablehnen"&&!await rueckfrage({titel:"Registrierung von "+fgName(FG.daten)+" ablehnen?",text:"Das Konto wird gelöscht.",ja:"Ablehnen",nein:"Abbrechen",gefahr:true}))return;
  try{
    var b=await freigabeRuf({modus:"entscheiden",token:FG.token,aktion:aktion});
    FG.ergebnis=b.ergebnis;REG=null;render();
  }catch(e){authMsg(errMsg(e),"err");}
}

/* ---------- Superadmin: Mehr › Registrierungen ---------- */
async function ladeRegistrierungen(){
  REG=REG||{zeilen:null,fehler:null};REG.laedt=true;
  try{var r=await sbPub.rpc("registrierungen_liste");if(r.error)throw r.error;REG.zeilen=r.data||[];REG.fehler=null;}
  catch(e){REG.fehler=errMsg(e);if(!REG.zeilen)REG.zeilen=[];}
  REG.am=Date.now();REG.laedt=false;
  if(["registrierungen","zentrale","mehr","start","vorschlaege","erledigen"].indexOf(route().name)>=0)render();
}
window.addEventListener("hashchange",function(){if(REG)REG.am=0;});
function regOffen(){return ((REG&&REG.zeilen)||[]).filter(function(z){return z.status!=="freigegeben";});}
function regName(z){return [z.vorname,z.nachname].filter(Boolean).join(" ");}
function regZeile(id){return ((REG&&REG.zeilen)||[]).find(function(z){return z.user_id===id;})||null;}
async function regFreigeben(id){
  try{var r=await sbPub.rpc("registrierung_freigeben",{p_user:id});if(r.error)throw r.error;
    var z=regZeile(id)||ztKonto(id);closeModal(true);await Promise.all([ladeRegistrierungen(),ladeZentrale()]);toastOk(tf("{0} ist freigegeben",regName(z||{})||(z&&z.email)||""));}
  catch(e){toast(t("Freigeben fehlgeschlagen")+": "+errMsg(e),true);}
}
async function regAblehnen(id){
  var z=regZeile(id)||ztKonto(id);if(!z)return;
  if(!await rueckfrage({titel:tf("Registrierung von {0} ablehnen?",regName(z)||z.email),text:t("Das Konto wird gelöscht."),ja:t("Ablehnen"),gefahr:true}))return;
  try{var r=await sbPub.rpc("registrierung_ablehnen",{p_user:id});if(r.error)throw r.error;
    closeModal(true);await Promise.all([ladeRegistrierungen(),ladeZentrale()]);toast(t("Registrierung abgelehnt, Konto gelöscht"));}
  catch(e){toast(t("Ablehnen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Passwort vergessen für jemanden: der Link geht an die hinterlegte Adresse – keine Tippfehler möglich */
async function regPasswort(mail){
  if(!mail||!await rueckfrage({titel:t("Passwort zurücksetzen?"),text:tf("Der Link geht an {0}.",mail),ja:t("Link schicken")}))return;
  try{var r=await sb.auth.resetPasswordForEmail(mail,{redirectTo:location.origin+location.pathname});if(r.error)throw r.error;
    toastOk(tf("Link an {0} geschickt",mail));}
  catch(e){toast(t("Senden fehlgeschlagen")+": "+loginFehler(e),true);}
}
/* Startseite: wartende Registrierungen (E-Mail bestätigt) für die Verwaltungszeile */
function regWartend(){return IST_SUPERADMIN?regOffen().filter(function(z){return z.email_bestaetigt;}):[];}

/* ================= Umzug: Verträge, Dokumente, Arztdokumente, Nebenkosten in einen anderen Haushalt =================
   Regeln (mit dem User abgestimmt, 18.10.2026):
   - Ein Vertrag nimmt alle seine Dokumente mit, ein Vertrag mit Nebenkostenabrechnungen (Miete) auch diese samt Dokumenten.
   - Ein einzelnes Dokument eines bleibenden Vertrags: im Ziel dem Vertrag mit gleicher Vertrags- bzw. Kundennummer
     (+ gleiche Art) zuordnen, sonst „ohne Vertrag“. Eine einzelne Abrechnung hängt sich an den Mietvertrag des Ziels.
   - Personen: gleichnamige im Ziel verwenden, sonst dort anlegen.
   - Dubletten im Ziel: gleiche Datei → zusammenführen (Zielkopie bleibt), gleiche Vertragsnummer bzw. Kundennummer + Art →
     Verträge zusammenführen (leere Felder des Ziels füllen), gleicher Abrechnungszeitraum → Dokumente an die Ziel-Abrechnung.
   - Nur Admins des Quell-Haushalts (Datenbank-Trigger butler.umzug_nur_admin), Ziel: Mitglied (RLS).
   - Dateien ziehen mit: kopieren → umtragen (Pfad + Haushalt in einem Schritt, Prüfregel pfade_im_haus) → alte löschen. */
var UMZUG={hh:null,ziel:null,wahl:{v:{},d:{},n:{}},ansicht:"vertraege",q:"",bericht:null,laeuft:false,plan:null,zielDaten:null};
function umzugZiele(){return HOUSEHOLDS.filter(function(h){return !HH||h.id!==HH.id;});}
function umzugBereit(){
  if(!HH)return;
  if(UMZUG.hh!==HH.id){UMZUG.hh=HH.id;UMZUG.wahl={v:{},d:{},n:{}};UMZUG.ziel=null;UMZUG.q="";}
  var z=umzugZiele();
  if(UMZUG.ziel&&!z.some(function(h){return h.id===UMZUG.ziel;}))UMZUG.ziel=null;
  if(!UMZUG.ziel&&z.length===1)UMZUG.ziel=z[0].id;
}
function umzugMit(wahl){umzugBereit();UMZUG.wahl={v:{},d:{},n:{}};Object.keys(wahl).forEach(function(k){(wahl[k]||[]).forEach(function(id){UMZUG.wahl[k][id]=1;});});}
/* Auswahl samt allem, was automatisch mitkommt */
function umzugErweitern(wahl,quelle){
  var v={},n={},d={},grund={};
  Object.keys(wahl.v||{}).forEach(function(id){if(quelle.contracts.some(function(c){return c.id===id;}))v[id]=1;});
  quelle.nk.forEach(function(x){if(x.contract_id&&v[x.contract_id]){n[x.id]=1;grund["n"+x.id]="vertrag";}});
  Object.keys(wahl.n||{}).forEach(function(id){if(quelle.nk.some(function(x){return x.id===id;}))n[id]=1;});
  quelle.docs.forEach(function(x){
    if(x.contract_id&&v[x.contract_id]){d[x.id]=1;grund["d"+x.id]="vertrag";}
    else if(x.nk_id&&n[x.nk_id]){d[x.id]=1;grund["d"+x.id]="nk";}
  });
  Object.keys(wahl.d||{}).forEach(function(id){if(quelle.docs.some(function(x){return x.id===id;}))d[id]=1;});
  return {v:Object.keys(v),n:Object.keys(n),d:Object.keys(d),grund:grund};
}
function umzugQuelle(){return {contracts:CONTRACTS,docs:DOCS,nk:NK,persons:PERSONS};}
/* Ist dieser Vertrag im Ziel eindeutig derselbe? Vertragsnummer gleich, oder Kundennummer gleich bei gleicher Art
   (eine Kundennummer gilt bei manchen Anbietern für mehrere Verträge, z. B. Mobilfunk und Internet) */
function umzugGleicherVertrag(c,liste){
  var tr=liste.filter(function(z){
    return nummerGleich(c.vertragsnummer,z.vertragsnummer)||(nummerGleich(c.kundennummer,z.kundennummer)&&(c.art||"sonstiges")===(z.art||"sonstiges"));
  });
  return tr.length===1?tr[0]:null;
}
function umzugMieteImZiel(liste){
  var m=liste.filter(function(c){return c.art==="miete";});
  return aktiverZuerst(m);
}
/* Der Plan: was passiert mit jedem Eintrag? Rein rechnerisch, ohne Datenbank (prüfbar) */
function umzugPlan(wahl,quelle,ziel){
  var e=umzugErweitern(wahl,quelle),plan={ziel:ziel.id,vertraege:[],nk:[],dokumente:[],personen:{},arten:[],hinweise:[]};
  function byId(l,id){return l.find(function(x){return x.id===id;})||null;}
  var cZiel={},nZiel={};
  e.v.forEach(function(id){
    var c=byId(quelle.contracts,id),gl=umzugGleicherVertrag(c,ziel.contracts);
    plan.vertraege.push({c:c,aktion:gl?"zusammen":"verschieben",ziel:gl});
    cZiel[id]=gl?gl.id:id;
    if(!gl){
      if(plan.arten.indexOf(c.art||"sonstiges")<0)plan.arten.push(c.art||"sonstiges");
      if(ziel.contracts.some(function(z){return (z.art||"sonstiges")===(c.art||"sonstiges")&&anbieterGleich(z.anbieter,c.anbieter)===true;}))
        plan.hinweise.push(tf("„{0}“ gibt es im Ziel schon als eigenen Vertrag – bitte prüfen.",c.anbieter||artInfo(c.art).label));
    }
  });
  var mieteZiel=umzugMieteImZiel(ziel.contracts);
  e.n.forEach(function(id){
    var x=byId(quelle.nk,id),gl=ziel.nk.find(function(z){return z.von===x.von&&z.bis===x.bis;})||null;
    var vertrag=x.contract_id&&cZiel[x.contract_id]?cZiel[x.contract_id]:(mieteZiel?mieteZiel.id:null);
    plan.nk.push({n:x,aktion:gl?"zusammen":"verschieben",ziel:gl,vertrag:vertrag});
    nZiel[id]=gl?gl.id:id;
    if(gl&&Math.abs(nkSumme(gl)-nkSumme(x))>1)plan.hinweise.push(tf("Nebenkosten {0}: Summen weichen ab ({1} hier, {2} im Ziel) – die Werte im Ziel bleiben.",nkLabel(x),eur(nkSumme(x)),eur(nkSumme(gl))));
  });
  e.d.forEach(function(id){
    var x=byId(quelle.docs,id),dub=x.content_hash?ziel.docs.find(function(z){return z.content_hash===x.content_hash;})||null:null;
    var vertrag=null,nk=null;
    if(x.contract_id&&cZiel[x.contract_id])vertrag=cZiel[x.contract_id];
    else if(x.contract_id){var qc=byId(quelle.contracts,x.contract_id),zc=qc?umzugGleicherVertrag(qc,ziel.contracts):null;vertrag=zc?zc.id:null;}
    if(x.nk_id&&nZiel[x.nk_id])nk=nZiel[x.nk_id];
    plan.dokumente.push({d:x,aktion:dub?"zusammen":"verschieben",ziel:dub,vertrag:vertrag,nk:nk,mit:e.grund["d"+id]||null});
  });
  /* Personen der Einträge, die wirklich umziehen */
  plan.vertraege.concat(plan.dokumente).forEach(function(p){
    var o=p.c||p.d;if(p.aktion!=="verschieben"||!o.person_id)return;
    var pq=byId(quelle.persons,o.person_id);if(!pq)return;
    var pz=(ziel.persons||[]).find(function(z){return personSchluessel(z.name)===personSchluessel(pq.name);})||null;
    plan.personen[o.person_id]={name:pq.name,ziel:pz?pz.id:null};
  });
  return plan;
}
function umzugZahlen(plan){
  function z(l,a,f){return l.filter(function(p){return (!a||p.aktion===a)&&(!f||f(p));}).length;}
  return {v:plan.vertraege.length,vZus:z(plan.vertraege,"zusammen"),n:plan.nk.length,nZus:z(plan.nk,"zusammen"),
    d:z(plan.dokumente,null,function(p){return !istMed(p.d);}),med:z(plan.dokumente,null,function(p){return istMed(p.d);}),
    dZus:z(plan.dokumente,"zusammen"),pNeu:Object.keys(plan.personen).filter(function(k){return !plan.personen[k].ziel;}).length};
}
/* Daten des Ziels (Mitglied → lesbar) */
async function umzugZielLaden(hid){
  var r=await Promise.all([
    ohnePapierkorb(sb.from("contracts").select("*").eq("household_id",hid)),
    ohnePapierkorb(sb.from("documents").select("id,household_id,contract_id,nk_id,person_id,content_hash,storage_path,weitere_seiten,bereich,titel,filename").eq("household_id",hid)),
    sb.from("nk_abrechnungen").select("*").eq("household_id",hid),
    sb.from("persons").select("*").eq("household_id",hid),
    sb.from("household_setup").select("*").eq("household_id",hid).maybeSingle()
  ]);
  for(var i=0;i<4;i++)if(r[i].error)throw r[i].error;
  return {id:hid,contracts:r[0].data||[],docs:r[1].data||[],nk:r[2].data||[],persons:r[3].data||[],setup:(r[4]&&!r[4].error&&r[4].data)||null};
}
function umzugPfad(pfad,hid){var s=String(pfad||""),i=s.indexOf("/");return hid+"/"+(i>=0?s.slice(i+1):s);}
/* Datei(en) eines Dokuments in den Zielordner kopieren; liefert die neuen Pfade (bei Fehler wird aufgeräumt) */
async function umzugDateienKopieren(pfade,hid){
  var neu=[];
  try{
    for(var i=0;i<pfade.length;i++){
      var ziel=umzugPfad(pfade[i],hid),r=await sb.storage.from(BUCKET).copy(pfade[i],ziel);
      if(r.error&&/exist|duplicate|409/i.test(errMsg(r.error))){ziel=hid+"/u"+Date.now()+"_"+Math.random().toString(36).slice(2,6)+"_"+String(pfade[i]).split("/").pop();r=await sb.storage.from(BUCKET).copy(pfade[i],ziel);}
      if(r.error)throw new Error(netzFehler(r.error));
      neu.push(ziel);
    }
  }catch(e){await dateienWeg(neu);throw e;}
  return neu;
}
/* Leere Felder des Zielvertrags aus dem verschobenen füllen */
function umzugVertragFuellen(q,z){
  var upd={};
  ["produkt","kundennummer","vertragsnummer","vertragsstart","mindestlaufzeit_monate","kuendigungsfrist_monate","verlaengerung_monate","notizen"].forEach(function(k){
    if(leerWert(z[k])&&!leerWert(q[k]))upd[k]=q[k];
  });
  if(z.kosten==null&&q.kosten!=null){upd.kosten=q.kosten;upd.kosten_intervall=q.kosten_intervall;}
  var dq=q.details||{},dz=Object.assign({},z.details||{}),neu=false;
  Object.keys(dq).forEach(function(k){if(leerWert(dz[k])&&!leerWert(dq[k])){dz[k]=dq[k];neu=true;}});
  if(neu)upd.details=dz;
  return upd;
}
/* ---------- Ausführen ---------- */
async function umzugAusfuehren(plan,zd,melde){
  var Q=HH.id,Z=zd.id,log=[],zeilen=[],pmap={},schritt=0,gesamt=plan.vertraege.length+plan.nk.length+plan.dokumente.length;
  function weiter(){schritt++;melde(tf("{0} von {1} wird verschoben …",Math.min(schritt,gesamt),gesamt));}
  /* 1. Personen im Ziel finden oder anlegen */
  var pids=Object.keys(plan.personen);
  for(var i=0;i<pids.length;i++){
    var pp=plan.personen[pids[i]];
    if(pp.ziel){pmap[pids[i]]=pp.ziel;continue;}
    var pr=await sb.from("persons").insert({household_id:Z,name:pp.name}).select("id").single();
    if(!pr.error&&pr.data){pmap[pids[i]]=pr.data.id;zeilen.push({icon:"user",name:pp.name,text:t("im Ziel angelegt")});}
  }
  /* 2. Verträge */
  var cOk={};
  for(var a=0;a<plan.vertraege.length;a++){
    var pv=plan.vertraege[a],c=pv.c;weiter();
    try{
      if(pv.aktion==="verschieben"){
        var r1=await sb.from("contracts").update({household_id:Z,person_id:c.person_id?(pmap[c.person_id]||null):null}).eq("id",c.id).select("id");
        geschrieben(r1,t("Es wurde nichts geändert – fehlende Berechtigung?"));
        log.push({typ:"v",id:c.id,person:c.person_id||null});cOk[c.id]=c.id;
        zeilen.push({icon:"check",name:c.anbieter||artInfo(c.art).label,text:artInfo(c.art).label+" · "+t("verschoben")});
      }else{
        var upd=umzugVertragFuellen(c,pv.ziel);
        if(Object.keys(upd).length){var r2=await sb.from("contracts").update(upd).eq("id",pv.ziel.id).select("id");if(r2.error)throw r2.error;}
        cOk[c.id]=pv.ziel.id;
        zeilen.push({icon:"link",name:c.anbieter||artInfo(c.art).label,text:t("mit dem gleichen Vertrag im Ziel zusammengeführt")});
      }
    }catch(x){zeilen.push({icon:"alert",name:c.anbieter||artInfo(c.art).label,text:umzugFehler(x)});}
  }
  /* 3. Nebenkostenabrechnungen */
  var nOk={};
  for(var b=0;b<plan.nk.length;b++){
    var pn=plan.nk[b],n=pn.n;weiter();
    var vz=n.contract_id&&cOk[n.contract_id]?cOk[n.contract_id]:(n.contract_id&&plan.vertraege.some(function(p){return p.c.id===n.contract_id;})?null:pn.vertrag);
    try{
      if(pn.aktion==="verschieben"){
        var r3=await sb.from("nk_abrechnungen").update({household_id:Z,contract_id:vz}).eq("id",n.id).select("id");
        geschrieben(r3,t("Es wurde nichts geändert – fehlende Berechtigung?"));
        log.push({typ:"n",id:n.id,contract:n.contract_id||null});nOk[n.id]=n.id;
        zeilen.push({icon:"check",name:tf("Nebenkosten {0}",nkLabel(n)),text:t("verschoben")});
      }else{
        nOk[n.id]=pn.ziel.id;
        zeilen.push({icon:"link",name:tf("Nebenkosten {0}",nkLabel(n)),text:t("an die vorhandene Abrechnung im Ziel angehängt – Werte unverändert")});
      }
    }catch(x){zeilen.push({icon:"alert",name:tf("Nebenkosten {0}",nkLabel(n)),text:umzugFehler(x)});}
  }
  /* 4. Dokumente: Datei kopieren → umtragen → alte Datei löschen; Zusammenführen: Quell-Kopie entfernen */
  var mitDok=0;
  for(var k=0;k<plan.dokumente.length;k++){
    var pd=plan.dokumente[k],d=pd.d;weiter();
    var vertrag=d.contract_id&&cOk.hasOwnProperty(d.contract_id)?cOk[d.contract_id]:(plan.vertraege.some(function(p){return p.c.id===d.contract_id;})?null:pd.vertrag);
    var nk=d.nk_id&&nOk.hasOwnProperty(d.nk_id)?nOk[d.nk_id]:null;
    var pfade=dokPfade(d);
    try{
      if(pd.aktion==="zusammen"){
        var adopt={};
        if(!pd.ziel.contract_id&&vertrag)adopt.contract_id=vertrag;
        if(!pd.ziel.nk_id&&nk)adopt.nk_id=nk;
        if(Object.keys(adopt).length){var r4=await sb.from("documents").update(adopt).eq("id",pd.ziel.id);if(r4.error)throw r4.error;}
        var r5=await sb.from("documents").delete().eq("id",d.id).select("id");if(r5.error)throw r5.error;
        await dateienWeg(pfade);
        zeilen.push({icon:"link",name:docTitel(d),text:t("lag schon im Ziel – zusammengeführt")});
      }else{
        var neu=await umzugDateienKopieren(pfade,Z);
        var r6=await sb.from("documents").update({household_id:Z,storage_path:neu[0],weitere_seiten:neu.slice(1),contract_id:vertrag,nk_id:nk,
          person_id:d.person_id?(pmap[d.person_id]||null):null}).eq("id",d.id).select("id");
        if(r6.error||!r6.data||!r6.data.length){await dateienWeg(neu);throw r6.error||new Error(t("Es wurde nichts geändert – fehlende Berechtigung?"));}
        await dateienWeg(pfade);
        log.push({typ:"d",id:d.id,alt:{storage_path:d.storage_path,weitere_seiten:d.weitere_seiten||[],contract_id:d.contract_id||null,nk_id:d.nk_id||null,person_id:d.person_id||null},neu:neu});
        if(pd.mit)mitDok++;
        if(!pd.mit)zeilen.push({icon:"check",name:docTitel(d),text:vertrag?tf("verschoben → {0}",umzugVertragName(vertrag,plan,zd)):nk&&nkById(d.nk_id)?tf("verschoben → {0}",tf("Nebenkosten {0}",nkLabel(nkById(d.nk_id)))):t("verschoben · ohne Vertrag")});
      }
    }catch(x){
      zeilen.push({icon:"alert",name:docTitel(d),text:umzugFehler(x)});
      /* Bleibt das Dokument zurück, darf es nicht an einem Vertrag/einer Abrechnung im anderen Haushalt hängen */
      var los={};if(d.contract_id&&cOk[d.contract_id])los.contract_id=null;if(d.nk_id&&nOk[d.nk_id])los.nk_id=null;
      if(Object.keys(los).length)await nebenbei("Umzug",function(){return sb.from("documents").update(los).eq("id",d.id);});
    }
  }
  if(mitDok)zeilen.push({icon:"doc",name:tn(mitDok,"{0} Dokument","{0} Dokumente"),text:t("mit den Verträgen bzw. Abrechnungen umgezogen")});
  /* 5. Zusammengeführte Quell-Verträge/-Abrechnungen entfernen */
  var weg=plan.vertraege.filter(function(p){return p.aktion==="zusammen"&&cOk[p.c.id];}).map(function(p){return p.c.id;});
  if(weg.length){var rw;try{rw=await sb.from("contracts").delete().in("id",weg);}catch(e){rw={error:e};}
    if(rw&&rw.error)zeilen.push({icon:"alert",name:t("Zusammengeführte Verträge"),text:t("Die alten Einträge im bisherigen Haushalt ließen sich nicht löschen – bitte dort von Hand entfernen.")});}
  var wegN=plan.nk.filter(function(p){return p.aktion==="zusammen"&&nOk[p.n.id];}).map(function(p){return p.n.id;});
  if(wegN.length){var rwn;try{rwn=await sb.from("nk_abrechnungen").delete().in("id",wegN);}catch(e){rwn={error:e};}
    if(rwn&&rwn.error)zeilen.push({icon:"alert",name:t("Zusammengeführte Abrechnungen"),text:t("Die alten Einträge im bisherigen Haushalt ließen sich nicht löschen – bitte dort von Hand entfernen.")});}
  /* 6. Vertragsarten im Ziel anhaken, sonst wären die Verträge dort unsichtbar */
  var arten=(zd.setup&&Array.isArray(zd.setup.arten))?zd.setup.arten.slice():[],fehlt=plan.arten.filter(function(a){return a!=="sonstiges"&&arten.indexOf(a)<0;});
  if(fehlt.length){
    var ru;try{ru=await sb.from("household_setup").upsert({household_id:Z,arten:arten.concat(fehlt),eingerichtet:zd.setup?!!zd.setup.eingerichtet:false,updated_at:new Date().toISOString()});}catch(e){ru={error:e};}
    var artNamen=fehlt.map(function(a){return artInfo(a).label;}).join(", ");
    if(ru&&ru.error)zeilen.push({icon:"alert",name:t("Vertragsarten im Ziel nicht angehakt"),text:artNamen+" – "+t("bitte im Ziel unter Mehr › Vertragsarten anhaken, sonst bleiben die Verträge dort unsichtbar.")});
    else zeilen.push({icon:"check",name:t("Vertragsarten im Ziel angehakt"),text:artNamen});
  }
  plan.hinweise.forEach(function(h){zeilen.push({icon:"info",name:t("Hinweis"),text:h});});
  return {zeilen:zeilen,log:log,ziel:Z,quelle:Q};
}
function umzugVertragName(id,plan,zd){
  var c=plan.vertraege.find(function(p){return p.c.id===id;});if(c)return c.c.anbieter||artInfo(c.c.art).label;
  var z=zd.contracts.find(function(x){return x.id===id;});return z?(z.anbieter||artInfo(z.art).label):"";
}
function umzugFehler(x){
  var m=errMsg(x);
  if(/nur_admin_verschiebt/.test(m))return t("Nur Admins eines Haushalts können daraus verschieben.");
  if(/row-level security|row level security/i.test(m))return t("Im Ziel-Haushalt fehlt die Berechtigung.");
  return m;
}
/* ---------- Rückgängig: genau die verschobenen Einträge zurück (Zusammengeführtes bleibt) ---------- */
async function umzugZurueck(b,melde){
  var Q=b.quelle,fehler=0,n=0,gesamt=b.log.length;
  function weiter(){n++;melde(tf("{0} von {1} wird zurückgeschoben …",Math.min(n,gesamt),gesamt));}
  var v=b.log.filter(function(l){return l.typ==="v";}),nk=b.log.filter(function(l){return l.typ==="n";}),dk=b.log.filter(function(l){return l.typ==="d";});
  for(var i=0;i<v.length;i++){weiter();try{var r=await sb.from("contracts").update({household_id:Q,person_id:v[i].person}).eq("id",v[i].id).select("id");if(r.error||!r.data||!r.data.length)fehler++;}catch(e){fehler++;}}
  for(var j=0;j<nk.length;j++){weiter();try{var r2=await sb.from("nk_abrechnungen").update({household_id:Q,contract_id:nk[j].contract}).eq("id",nk[j].id).select("id");if(r2.error||!r2.data||!r2.data.length)fehler++;}catch(e){fehler++;}}
  for(var k=0;k<dk.length;k++){
    weiter();var l=dk[k];
    try{
      var alt=[l.alt.storage_path].concat(l.alt.weitere_seiten||[]),kopiert=[];
      for(var p=0;p<l.neu.length;p++){var c=await sb.storage.from(BUCKET).copy(l.neu[p],alt[p]);if(c.error)throw c.error;kopiert.push(alt[p]);}
      var r3=await sb.from("documents").update({household_id:Q,storage_path:alt[0],weitere_seiten:alt.slice(1),contract_id:l.alt.contract_id,nk_id:l.alt.nk_id,person_id:l.alt.person_id}).eq("id",l.id).select("id");
      if(r3.error||!r3.data||!r3.data.length){await dateienWeg(kopiert);throw r3.error||new Error("–");}
      await dateienWeg(l.neu);
    }catch(e){fehler++;}
  }
  return fehler;
}
/* ---------- Ablauf ---------- */
async function umzugPruefen(){
  umzugBereit();
  if(!UMZUG.ziel){toast(t("Bitte zuerst das Ziel wählen."),true);return;}
  if(!ichAdmin(HH.id)){toast(t("Nur Admins eines Haushalts können daraus verschieben."),true);return;}
  var e=umzugErweitern(UMZUG.wahl,umzugQuelle());
  if(!e.v.length&&!e.n.length&&!e.d.length){toast(t("Bitte etwas auswählen."),true);return;}
  nkArbeit(t("Ziel wird geprüft …"));
  try{
    var zd=await umzugZielLaden(UMZUG.ziel),plan=umzugPlan(UMZUG.wahl,umzugQuelle(),zd);
    UMZUG.plan=plan;UMZUG.zielDaten=zd;
    umzugBestaetigung(plan,zd);
  }catch(x){closeModal(true);toast(t("Ziel konnte nicht geladen werden")+": "+errMsg(x),true);}
}
function umzugZielName(id){var h=hausById(id);return h?(h.name||t("Haushalt")):"";}
function umzugBestaetigung(plan,zd){
  var z=umzugZahlen(plan),zeilen=[];
  if(z.v)zeilen.push(["vertrag",tn(z.v,"{0} Vertrag","{0} Verträge"),z.vZus?tn(z.vZus,"{0} wird mit dem gleichen Vertrag im Ziel zusammengeführt","{0} werden mit den gleichen Verträgen im Ziel zusammengeführt"):""]);
  if(z.d)zeilen.push(["doc",tn(z.d,"{0} Dokument","{0} Dokumente"),""]);
  if(z.med)zeilen.push(["stethoskop",tn(z.med,"{0} Arztdokument","{0} Arztdokumente"),""]);
  if(z.n)zeilen.push(["beleg_haus",tn(z.n,"{0} Nebenkostenabrechnung","{0} Nebenkostenabrechnungen"),z.nZus?tn(z.nZus,"{0} kommt an die vorhandene Abrechnung","{0} kommen an vorhandene Abrechnungen"):""]);
  if(z.dZus)zeilen.push(["link",tn(z.dZus,"{0} Datei liegt schon im Ziel","{0} Dateien liegen schon im Ziel"),t("werden zusammengeführt")]);
  if(z.pNeu)zeilen.push(["user",tn(z.pNeu,"{0} Person wird im Ziel angelegt","{0} Personen werden im Ziel angelegt"),""]);
  openModal('<h2 class="mhead">'+esc(tf("Nach „{0}“ verschieben?",umzugZielName(zd.id)))+'</h2>'+
    '<div class="dlist">'+zeilen.map(function(r){
      return '<div class="drow3"><span class="di">'+sym(r[0])+'</span><span class="db"><span class="dn">'+esc(r[1])+'</span>'+(r[2]?'<span class="dm"><span>'+esc(r[2])+'</span></span>':"")+'</span></div>';
    }).join("")+'</div>'+
    (plan.hinweise.length?'<div class="sug warn" style="margin-top:12px"><span class="si">'+ic("alert")+'</span><div class="sb2"><div class="sx">'+plan.hinweise.map(esc).join("<br>")+'</div></div></div>':"")+
    '<div class="factions"><button class="btn full" data-a="uz-los">'+ic("check")+' '+t("Jetzt verschieben")+'</button>'+
    '<button class="btn ghost full" data-a="modal-close">'+t("Abbrechen")+'</button></div>');
}
async function umzugLos(){
  if(UMZUG.laeuft||!UMZUG.plan)return;
  UMZUG.laeuft=true;var plan=UMZUG.plan,zd=UMZUG.zielDaten,b=null;
  nkArbeit(t("Wird verschoben …"));
  try{b=await umzugAusfuehren(plan,zd,nkArbeitText);}
  catch(x){b={zeilen:[{icon:"alert",name:t("Umzug"),text:errMsg(x)}],log:[],ziel:zd.id,quelle:HH.id};}
  finally{UMZUG.laeuft=false;}
  UMZUG.wahl={v:{},d:{},n:{}};UMZUG.plan=null;UMZUG.bericht=b;
  umzugMelden(b);
  try{await ladeDaten();}catch(e){}
  closeModal(true);render();umzugBerichtZeigen();
}
function umzugBerichtZeigen(){
  var b=UMZUG.bericht;if(!b)return;
  var zurueck=b.log.length&&ichAdmin(b.ziel)&&HH&&HH.id===b.quelle;
  openModal('<h2 class="mhead">'+esc(tf("Nach „{0}“ verschoben",umzugZielName(b.ziel)))+'</h2><div class="dlist">'+b.zeilen.map(function(z){
    return '<div class="drow3"><span class="di">'+sym(z.icon)+'</span><span class="db"><span class="dn">'+esc(z.name)+'</span><span class="dm"><span>'+esc(z.text)+'</span></span></span></div>';
  }).join("")+'</div>'+
  '<div class="factions">'+
    '<button class="btn full" data-a="uz-wechseln" data-id="'+esc(b.ziel)+'">'+ic("house")+' '+esc(tf("Zu „{0}“ wechseln",umzugZielName(b.ziel)))+'</button>'+
    (zurueck?'<button class="btn ghost full" data-a="uz-zurueck">'+ic("refresh")+' '+t("Rückgängig")+'</button>':"")+
    '<button class="btn ghost full" data-a="uz-fertig">'+t("Fertig")+'</button></div>');
}
async function umzugRueckgaengig(){
  var b=UMZUG.bericht;if(!b||UMZUG.laeuft)return;
  UMZUG.laeuft=true;nkArbeit(t("Wird zurückgeschoben …"));
  var fehler=0;
  try{fehler=await umzugZurueck(b,nkArbeitText);}catch(e){fehler=1;}
  finally{UMZUG.laeuft=false;}
  UMZUG.bericht=null;
  try{await ladeDaten();}catch(e){}
  closeModal(true);render();
  toast(fehler?tn(fehler,"{0} Eintrag konnte nicht zurückgeschoben werden.","{0} Einträge konnten nicht zurückgeschoben werden."):t("Zurückgeschoben"),!!fehler,null,!fehler);
}
/* ---------- Ansicht ---------- */
function umzugImplizit(kind,id,e){return !UMZUG.wahl[kind][id]&&e[kind].indexOf(id)>=0;}
function umzugZeile(kind,id,icon,name,meta,such,e){
  var an=!!UMZUG.wahl[kind][id],mit=umzugImplizit(kind,id,e);
  return '<div class="drow3 wahl'+(an||mit?" an":"")+(mit?" mit":"")+'" data-such="'+esc(suchNorm(such))+'">'+
    '<button class="wbox" data-a="uz-wahl" data-k="'+kind+'" data-id="'+esc(id)+'" role="checkbox" aria-checked="'+(an||mit)+'" aria-label="'+esc(t("Auswählen"))+'">'+(an||mit?ic("check",16):"")+'</button>'+
    '<button class="wtxt" data-a="uz-wahl" data-k="'+kind+'" data-id="'+esc(id)+'"><span class="dn">'+sym(icon)+' '+esc(name)+'</span>'+
      '<span class="dm">'+meta.filter(Boolean).map(function(m){return '<span>'+esc(m)+'</span>';}).join("")+(mit?'<span class="pill">'+t("kommt mit")+'</span>':"")+'</span></button></div>';
}
function umzugListe(e){
  var a=UMZUG.ansicht,zeilen=[];
  if(a==="vertraege"){
    CONTRACTS.slice().sort(function(x,y){return String(x.anbieter||"").localeCompare(String(y.anbieter||""));}).forEach(function(c){
      var ai=artInfo(c.art||"sonstiges"),nd=DOCS.filter(function(d){return d.contract_id===c.id;}).length,nn=NK.filter(function(n){return n.contract_id===c.id;}).length;
      zeilen.push(umzugZeile("v",c.id,ai.icon,c.anbieter||ai.label,[ai.label,nd?tn(nd,"{0} Dokument","{0} Dokumente"):"",nn?tn(nn,"{0} Abrechnung","{0} Abrechnungen"):""],[c.anbieter,ai.label,c.produkt,c.kundennummer,c.vertragsnummer].join(" "),e));
    });
  }else if(a==="dokumente"||a==="gesundheit"){
    DOCS.filter(function(d){return a==="gesundheit"?istMed(d):!istMed(d);}).slice().sort(function(x,y){return String(docDatum(y)).localeCompare(String(docDatum(x)));}).forEach(function(d){
      var c=hatVertrag(d)?vertragById(d.contract_id):null,ty=istMed(d)?medTypInfo(d.med_typ):dtInfo(d.doc_type);
      zeilen.push(umzugZeile("d",d.id,ty.icon,docTitel(d),[fmtDate(istMed(d)?medDatum(d):docDatum(d)),istMed(d)?(d.arzt||""):(c?(c.anbieter||artInfo(c.art).label):nkById(d.nk_id)?tf("Nebenkosten {0}",nkLabel(nkById(d.nk_id))):istNkDok(d)?t("Nebenkosten"):t("ohne Vertrag"))],[docTitel(d),d.filename,d.arzt,c?c.anbieter:""].join(" "),e));
    });
  }else{
    nkSortiert().slice().reverse().forEach(function(n){
      var nd=DOCS.filter(function(d){return d.nk_id===n.id;}).length;
      zeilen.push(umzugZeile("n",n.id,"beleg_haus",tf("Nebenkosten {0}",nkLabel(n)),[fmtDate(n.von)+"–"+fmtDate(n.bis),eur(nkSumme(n)),nd?tn(nd,"{0} Dokument","{0} Dokumente"):""],"nebenkosten "+nkLabel(n),e));
    });
  }
  return zeilen.length?'<section class="card"><div class="dlist" id="uzliste">'+zeilen.join("")+'</div><p class="hint" id="uzleer" hidden>'+t("Nichts gefunden.")+'</p></section>'
    :'<section class="card"><p class="hint">'+t("Hier gibt es nichts zu verschieben.")+'</p></section>';
}
function viewUmzug(){
  /* zurück dorthin, wo es losging: Vertrag, Dokumente oder Häuser & Mitglieder */
  var pz=route().params,cz=pz.von==="vertrag"&&pz.id?vertragById(pz.id):null;
  var kopf=(cz?zurueck("#/vertrag?id="+cz.id,cz.anbieter||artInfo(cz.art).label)
    :(pz.von==="dokumente"?zurueck("#/dokumente",t("Dokumente")):zurueck("#/haushalte",t("Häuser & Mitglieder"))))+seitenTitel(t("In anderen Haushalt verschieben"));
  umzugBereit();
  var ziele=umzugZiele();
  if(!ziele.length)return kopf+'<section class="card"><p class="hint">'+t("Dafür brauchst du einen zweiten Haushalt.")+'</p>'+
    '<div class="factions"><a class="btn" href="#/haushalte">'+ic("users")+' '+t("Häuser & Mitglieder")+'</a></div></section>';
  if(!ichAdmin(HH.id))return kopf+'<section class="card"><p class="hint">'+esc(tf("Nur Admins von „{0}“ können daraus verschieben.",HH.name||t("Haushalt")))+'</p></section>';
  var e=umzugErweitern(UMZUG.wahl,umzugQuelle()),summe=e.v.length+e.n.length+e.d.length;
  var tabs=[["vertraege",t("Verträge"),"v"],["dokumente",t("Dokumente"),"d"],["gesundheit",t("Gesundheit"),"d"],["nebenkosten",t("Nebenkosten"),"n"]];
  function zahl(k,a){
    if(k==="v")return e.v.length;if(k==="n")return e.n.length;
    return e.d.filter(function(id){var d=dokById(id);return d&&(a==="gesundheit"?istMed(d):!istMed(d));}).length;
  }
  return kopf+
    '<p class="hint" style="margin:-6px 0 14px">'+esc(tf("Aus „{0}“",HH.name||t("Haushalt")))+'</p>'+
    '<div class="filt"><select class="sel" id="uzZiel" aria-label="'+esc(t("Ziel-Haushalt"))+'">'+
      (ziele.length>1?'<option value="">'+t("Ziel wählen …")+'</option>':"")+
      ziele.map(function(h){return '<option value="'+esc(h.id)+'"'+(UMZUG.ziel===h.id?" selected":"")+'>→ '+esc(h.name||t("Haushalt"))+'</option>';}).join("")+
    '</select></div>'+
    '<div class="langrow dokf uztabs">'+tabs.map(function(tb){
      var nz=zahl(tb[2],tb[0]);
      return '<button class="lb'+(UMZUG.ansicht===tb[0]?" on":"")+'" data-a="uz-ansicht" data-k="'+tb[0]+'">'+tb[1]+(nz?' <span class="pill">'+nz+'</span>':"")+'</button>';
    }).join("")+'</div>'+
    '<div class="filt dsrow"><input class="inp" id="uzsuche" type="search" value="'+esc(UMZUG.q)+'" placeholder="'+esc(t("Suchen"))+'" aria-label="'+esc(t("Suchen"))+'" autocomplete="off">'+
      '<button class="btn ghost sm" data-a="uz-alle">'+t("Alle")+'</button></div>'+
    '<div class="factions uzaktion">'+
      '<button class="btn" data-a="uz-pruefen"'+(summe&&UMZUG.ziel?"":" disabled")+'>'+ic("check")+' '+
        (summe?tn(summe,"{0} Eintrag verschieben","{0} Einträge verschieben"):t("Einträge antippen"))+'</button>'+
      (summe?'<button class="btn ghost" data-a="uz-leeren">'+t("Auswahl aufheben")+'</button>':"")+
    '</div>'+
    umzugListe(e);
}
/* Suche ohne neu zu zeichnen */
function umzugFilter(q){
  UMZUG.q=String(q||"");var w=suchWoerter(UMZUG.q),treffer=0;
  document.querySelectorAll("#uzliste>[data-such]").forEach(function(z){
    var ja=suchTrifft(String(z.getAttribute("data-such")),w);z.hidden=!ja;if(ja)treffer++;
  });
  var l=$("#uzleer");if(l)l.hidden=!!treffer;
}
function umzugWahl(kind,id){
  var e=umzugErweitern(UMZUG.wahl,umzugQuelle());
  if(umzugImplizit(kind,id,e)){toast(kind==="n"?t("Kommt mit dem Mietvertrag mit."):t("Kommt mit dem Vertrag bzw. der Abrechnung mit."));return;}
  if(UMZUG.wahl[kind][id])delete UMZUG.wahl[kind][id];else UMZUG.wahl[kind][id]=1;
  umzugNeuZeichnen();
}
/* „Alle“ meint alle, die gerade zu sehen sind (Reiter + Suche); sind alle schon gewählt, hebt es auf */
function umzugAlle(){
  var kind=UMZUG.ansicht==="vertraege"?"v":(UMZUG.ansicht==="nebenkosten"?"n":"d"),ids=[];
  document.querySelectorAll("#uzliste>[data-such]").forEach(function(z){if(!z.hidden){var b=z.querySelector("[data-id]");if(b)ids.push(b.getAttribute("data-id"));}});
  var alle=ids.length&&ids.every(function(id){return UMZUG.wahl[kind][id];});
  ids.forEach(function(id){if(alle)delete UMZUG.wahl[kind][id];else UMZUG.wahl[kind][id]=1;});
  umzugNeuZeichnen();
}
function umzugNeuZeichnen(){var y=window.scrollY;render();if(UMZUG.q)umzugFilter(UMZUG.q);window.scrollTo(0,y);}

/* ================= Zentrale (Superadmin) =================
   Verwaltungsdaten aller Konten und Haushalte – keine Inhalte: Dokumente, Verträge und Werte bleiben im Haushalt.
   Alles kommt in einem Aufruf (zentrale_daten). Die KI-Grenzen gelten für All-Home und AllTrack zusammen
   (public.ki_einstellungen, jede KI-Funktion liest sie bei jedem Aufruf). Die Seiten bleiben deutsch wie die Anmeldung. */
var ZT=null;                                       /* {daten, fehler, am, laedt} */
var ZT_ANSICHT={tab:"uebersicht",ef:"alle",zr:"monat"};
var ZT_GESEHEN="ah_zentrale_gesehen";             /* letzter Blick auf die Ereignisse (je Gerät) */
var ZT_TABS=[["uebersicht","Übersicht"],["ki","KI"],["konten","Konten"],["haushalte","Haushalte"],["ereignisse","Ereignisse"]];
var ZT_TYP={registrierung:["user","konten"],freigabe:["check","konten"],ablehnung:["x","konten"],sperre:["shield","konten"],entsperrt:["check","konten"],
  rolle:["users","konten"],konto_geloescht:["trash","konten"],budget:["euro","ki"],ki_abgewiesen:["alert","ki"],umzug:["swap","umzug"],fehler:["alert","fehler"]};
var ZT_FILTER=[["alle","Alle"],["konten","Konten"],["ki","KI"],["fehler","Fehler"],["umzug","Umzüge"]];
var ZT_ZEITRAUM=[["heute","Heute"],["7","7 Tage"],["monat","Monat"],["vormonat","Vormonat"]];
var ZT_PLUS=5;                                     /* „Nur heute +5 $“ */
var SPEICHER_FREI=1024*1024*1024;                  /* Supabase Free: 1 GB Speicher */

function usd(n){if(n==null||isNaN(n))return "–";return Number(n).toLocaleString("de-DE",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:2});}
function ztBytes(b){b=Number(b)||0;return b>=1073741824?num(b/1073741824,2)+" GB":(b>=1048576?num(b/1048576,1)+" MB":num(b/1024,0)+" kB");}
function ztGesehen(){try{return Number(localStorage.getItem(ZT_GESEHEN))||0;}catch(e){return 0;}}
function ztGesehenSetzen(){try{localStorage.setItem(ZT_GESEHEN,String(Date.now()));}catch(e){}}

async function ladeZentrale(){
  if(!IST_SUPERADMIN)return;
  ZT=ZT||{daten:null,fehler:null};ZT.laedt=true;
  try{var r=await sbPub.rpc("zentrale_daten");if(r.error)throw r.error;ZT.daten=r.data||null;ZT.fehler=null;}
  catch(e){ZT.fehler=errMsg(e);}
  ZT.am=Date.now();ZT.laedt=false;
  if(["zentrale","registrierungen","mehr","start","vorschlaege","erledigen"].indexOf(route().name)>=0)render();
}
window.addEventListener("hashchange",function(){if(ZT)ZT.am=0;});

/* ---------- Kennzahlen aus den Rohdaten ---------- */
/* Der KI-Tag und -Monat laufen in UTC wie in der Datenbank (ai_cost_today) */
function ztTagBeginn(){var d=new Date();return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());}
function ztMonatBeginn(vor){var d=new Date();return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-(vor?1:0),1);}
function ztNeuerTag(){var d=new Date(ztTagBeginn()+864e5);return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");}
function ztSumme(l){return l.reduce(function(s,r){return s+(Number(r.usd)||0);},0);}
function ztKiSeit(ab,bis){return ((ZT&&ZT.daten&&ZT.daten.ki)||[]).filter(function(r){var z=Date.parse(r.t);return z>=ab&&(bis==null||z<bis);});}
function ztBudget(){
  var D=ZT&&ZT.daten;if(!D||!D.einstellungen)return null;
  var e=D.einstellungen,heute=ztSumme(ztKiSeit(ztTagBeginn())),monat=ztSumme(ztKiSeit(ztMonatBeginn()));
  return {heute:heute,tag:Number(e.tag_wirksam)||0,tagBasis:Number(e.tag)||0,extra:Number(e.extra)||0,monat:monat,monatBudget:Number(e.monat)||0,limit:Number(e.limit)||0};
}
function ztAnteil(a,b){return b>0?a/b:(a>0?1:0);}
function ztStufe(q){return q>=1?"bad":(q>=0.8?"warn":"");}
function ztBalken(a,b){var q=ztAnteil(a,b);
  return '<div class="ztbar '+ztStufe(q)+'" role="img" aria-label="'+esc(Math.round(q*100)+" %")+'"><i style="width:'+Math.min(100,Math.round(q*100))+'%"></i></div>';}
function ztEreignisse(){return (ZT&&ZT.daten&&ZT.daten.ereignisse)||[];}
function ztNeu(){var g=ztGesehen();return ztEreignisse().filter(function(e){return (e.stufe==="warn"||e.stufe==="fehler")&&Date.parse(e.t)>g;});}
function ztKonten(){return (ZT&&ZT.daten&&ZT.daten.konten)||[];}
function ztHaushalte(){return (ZT&&ZT.daten&&ZT.daten.haushalte)||[];}
function ztHhName(id){var h=ztHaushalte().find(function(x){return x.id===id;});return h?(h.name||"Haushalt"):null;}
function ztName(k){return [k.vorname,k.nachname].filter(Boolean).join(" ")||k.email||"?";}
function ztOffen(){return ztKonten().filter(function(k){return k.status==="offen";});}
/* Zahl am Eintrag „Zentrale“: wartende Registrierungen + neue Warnungen/Fehler */
function ztZahl(){return ztOffen().filter(function(k){return k.email_bestaetigt;}).length+ztNeu().length;}

/* ---------- Hinweis auf der Startseite (nur Superadmin): Teil der Verwaltungszeile ---------- */
function ztHinweise(){
  if(!IST_SUPERADMIN)return [];
  var b=ztBudget();if(!b)return [];
  var v=[],qt=ztAnteil(b.heute,b.tag),qm=ztAnteil(b.monat,b.monatBudget);
  if(qm>=0.8)v.push(qm>=1?t("KI-Monatsbudget ausgeschöpft"):tf("KI-Monatsbudget zu {0} % verbraucht",Math.round(qm*100)));
  if(qt>=0.8)v.push(qt>=1?t("KI-Tagesbudget ausgeschöpft"):tf("KI-Tagesbudget zu {0} % verbraucht",Math.round(qt*100)));
  return v;
}

/* ---------- Ansicht ---------- */
function viewZentrale(){
  var kopf=zurueck("#/mehr","Mehr")+seitenTitel("Zentrale");
  if(!IST_SUPERADMIN)return kopf+'<section class="card"><p class="hint">Nur für den Superadmin.</p></section>';
  var p=route().params;
  if(p.tab&&ZT_TABS.some(function(x){return x[0]===p.tab;}))ZT_ANSICHT.tab=p.tab;
  if(!ZT||(!ZT.laedt&&Date.now()-(ZT.am||0)>10000))ladeZentrale();
  if(!ZT||!ZT.daten)return kopf+(ZT&&ZT.fehler?fehlerKarte(ZT.fehler):LAEDT_KARTE);
  var neu=ztNeu().length,offen=ztOffen().length;
  var tabs='<div class="langrow zttabs" role="tablist">'+ZT_TABS.map(function(x){
    var z=x[0]==="konten"?offen:(x[0]==="ereignisse"?neu:0);
    return '<button class="lb'+(ZT_ANSICHT.tab===x[0]?" on":"")+'" role="tab" aria-selected="'+(ZT_ANSICHT.tab===x[0])+'" data-a="zt-tab" data-k="'+x[0]+'">'+x[1]+(z?' <span class="pill">'+z+'</span>':"")+'</button>';
  }).join("")+'</div>';
  var inhalt={uebersicht:ztUebersicht,ki:ztKi,konten:ztKontenAnsicht,haushalte:ztHaushalteAnsicht,ereignisse:ztEreignisAnsicht}[ZT_ANSICHT.tab]();
  if(ZT_ANSICHT.tab==="ereignisse")setTimeout(ztGesehenSetzen,0);
  return kopf+(ZT.fehler?fehlerKarte(ZT.fehler):"")+tabs+inhalt;
}
function ztKpi(label,wert,unter,href,extra){
  return (href?'<a class="kpi" href="'+href+'">':'<div class="kpi">')+'<div class="kl">'+label+'</div><div class="kv">'+wert+'</div>'+(extra||"")+
    (unter?'<div class="ks">'+unter+'</div>':"")+(href?'</a>':'</div>');
}
function ztUebersicht(){
  var b=ztBudget(),K=ztKonten(),H=ztHaushalte(),E=ztEreignisse(),tag=Date.now()-864e5;
  var fehler24=E.filter(function(e){return e.typ==="fehler"&&Date.parse(e.t)>tag;}).length;
  var abgew24=E.filter(function(e){return e.typ==="ki_abgewiesen"&&Date.parse(e.t)>tag;}).length;
  var aktiv=K.filter(function(k){return k.zuletzt_angemeldet&&Date.parse(k.zuletzt_angemeldet)>Date.now()-7*864e5;}).length;
  var offen=ztOffen();
  return '<div class="kpis ztkpis">'+
      ztKpi("KI heute",usd(b.heute),"von "+usd(b.tag)+(b.extra?" (inkl. +"+usd(b.extra)+")":""),"#/zentrale?tab=ki",ztBalken(b.heute,b.tag))+
      ztKpi("KI im Monat",usd(b.monat),"von "+usd(b.monatBudget),"#/zentrale?tab=ki",ztBalken(b.monat,b.monatBudget))+
      ztKpi("Registrierungen",String(offen.length),offen.length?"warten auf Freigabe":"niemand wartet","#/zentrale?tab=konten")+
      ztKpi("Letzte 24 Stunden",String(fehler24+abgew24),[tn(fehler24,"{0} Fehler","{0} Fehler"),tn(abgew24,"{0} KI-Abweisung","{0} KI-Abweisungen")].join(" · "),"#/zentrale?tab=ereignisse")+
      ztKpi("Aktiv (7 Tage)",String(aktiv),"von "+tn(K.length,"{0} Konto","{0} Konten"),"#/zentrale?tab=konten")+
      ztKpi("Haushalte",String(H.length),ztBytes(H.reduce(function(s,h){return s+(Number(h.speicher)||0);},0))+" Speicher","#/zentrale?tab=haushalte")+
    '</div>'+
    '<div class="sect">Letzte Ereignisse</div>'+
    (E.length?'<section class="card"><div class="dlist">'+E.slice(0,6).map(ztEreignisZeile).join("")+'</div>'+
      '<div class="factions" style="margin-top:10px"><a class="btn ghost sm" href="#/zentrale?tab=ereignisse">Alle Ereignisse</a></div></section>'
     :'<section class="card"><p class="hint" style="margin:0">Noch keine Ereignisse.</p></section>');
}

/* ---------- KI ---------- */
function ztZeitraum(){
  var z=ZT_ANSICHT.zr,jetzt=Date.now();
  if(z==="heute")return [ztTagBeginn(),null];
  if(z==="7")return [jetzt-7*864e5,null];
  if(z==="vormonat")return [ztMonatBeginn(true),ztMonatBeginn()];
  return [ztMonatBeginn(),null];
}
function ztApp(mode){return /^allhome-/.test(String(mode||""))?"All-Home":"AllTrack";}
function ztGruppe(titel,rows,schluessel){
  var g={};rows.forEach(function(r){var k=schluessel(r);(g[k]=g[k]||{n:0,usd:0});g[k].n++;g[k].usd+=Number(r.usd)||0;});
  var l=Object.keys(g).map(function(k){return {k:k,n:g[k].n,usd:g[k].usd};}).sort(function(a,b){return b.usd-a.usd;});
  if(!l.length)return "";
  var max=l[0].usd||1;
  return '<div class="sect">'+titel+'</div><section class="card"><div class="ztliste">'+l.map(function(x){
    return '<div class="ztz"><div class="ztzk"><span class="ztzn">'+esc(x.k)+'</span><span class="ztzw">'+usd(x.usd)+'</span></div>'+
      '<div class="ztbar fein"><i style="width:'+Math.max(2,Math.round(x.usd/max*100))+'%"></i></div>'+
      '<div class="ztzm">'+tn(x.n,"{0} Aufruf","{0} Aufrufe")+'</div></div>';
  }).join("")+'</div></section>';
}
function ztKi(){
  var b=ztBudget(),e=ZT.daten.einstellungen||{},zr=ztZeitraum(),rows=ztKiSeit(zr[0],zr[1]);
  var abgew=ztEreignisse().filter(function(x){var z=Date.parse(x.t);return x.typ==="ki_abgewiesen"&&z>=zr[0]&&(zr[1]==null||z<zr[1]);});
  var fehl=rows.filter(function(r){return r.ok===false;}).length;
  return '<section class="card ztbudget">'+
      '<div class="ztbk"><span>Heute</span><b>'+usd(b.heute)+' <span class="mut">von '+usd(b.tag)+'</span></b></div>'+ztBalken(b.heute,b.tag)+
      '<div class="ztbm">'+(b.extra?"davon nur heute +"+usd(b.extra)+" · ":"")+'neuer Tag ab '+ztNeuerTag()+' Uhr</div>'+
      '<div class="ztbk" style="margin-top:14px"><span>Dieser Monat</span><b>'+usd(b.monat)+' <span class="mut">von '+usd(b.monatBudget)+'</span></b></div>'+ztBalken(b.monat,b.monatBudget)+
      '<div class="factions" style="margin-top:14px"><button class="btn" data-a="zt-plus">'+ic("plus")+' Nur heute +'+ZT_PLUS+' $</button></div>'+
    '</section>'+
    '<div class="sect">Grenzen</div><section class="card"><form id="ztGrenzen" novalidate>'+
      '<div class="two">'+fld("Tagesbudget ($)",inp("zt_tag",e.tag,"number",' min="0" max="500" step="0.5" inputmode="decimal"'))+
        fld("Monatsbudget ($)",inp("zt_monat",e.monat,"number",' min="0" max="5000" step="1" inputmode="decimal"'))+'</div>'+
      fld("Aufrufe je Person und Tag",inp("zt_limit",e.limit,"number",' min="1" max="1000" step="1" inputmode="numeric"'))+
      '<p class="hint" style="margin:0 0 12px">Gilt für All-Home und AllTrack zusammen.'+(e.geaendert_am?' Zuletzt geändert '+datumZeit(e.geaendert_am)+'.':"")+'</p>'+
      '<div class="factions"><button class="btn" type="submit">'+ic("check")+' Speichern</button></div>'+
    '</form></section>'+
    '<div class="langrow zttabs ztzr">'+ZT_ZEITRAUM.map(function(x){return '<button class="lb'+(ZT_ANSICHT.zr===x[0]?" on":"")+'" data-a="zt-zr" data-k="'+x[0]+'">'+x[1]+'</button>';}).join("")+'</div>'+
    '<div class="kpis">'+
      ztKpi("Verbrauch",usd(ztSumme(rows)),tn(rows.length,"{0} Aufruf","{0} Aufrufe")+(fehl?" · "+tn(fehl,"{0} ohne Ergebnis","{0} ohne Ergebnis"):""))+
      ztKpi("Abgewiesen",String(abgew.length),abgew.length?"Budget, Limit oder Guthaben":"keine")+
    '</div>'+
    (rows.length?ztGruppe("Nach App",rows,function(r){return ztApp(r.mode);})+
      ztGruppe("Nach Funktion",rows,function(r){return KI_ZWECK[r.mode]||r.mode||"KI";})+
      ztGruppe("Nach Haushalt",rows,function(r){return ztHhName(r.hh)||"ohne Haushalt";})+
      ztGruppe("Nach Person",rows,function(r){return r.email||"ehemaliges Konto";})+
      ztGruppe("Nach Modell",rows,function(r){return kiModell(r.model);})
     :'<section class="card"><p class="hint" style="margin:0">Keine KI-Aufrufe in diesem Zeitraum.</p></section>')+
    (abgew.length?'<div class="sect">Abgewiesene Aufrufe</div><section class="card"><div class="dlist">'+abgew.slice(0,30).map(ztEreignisZeile).join("")+'</div></section>':"");
}
async function ztPlus(){
  if(!await rueckfrage({titel:tf("KI-Budget nur für heute um {0} $ erhöhen?",ZT_PLUS),ja:t("Erhöhen")}))return;
  try{var r=await sbPub.rpc("ki_heute_erhoehen",{p_usd:ZT_PLUS});if(r.error)throw r.error;
    await ladeZentrale();toastOk(tf("Heute jetzt {0}",usd(r.data)));}
  catch(e){toast(t("Erhöhen fehlgeschlagen")+": "+errMsg(e),true);}
}
async function ztGrenzenSpeichern(){
  if(zahlFehlt(["zt_tag","zt_monat","zt_limit"])){toast("Bitte eine Zahl eingeben, z. B. 9,90.",true);return;}
  var tag=valNum("zt_tag"),monat=valNum("zt_monat"),lim=valNum("zt_limit");
  if(tag==null||tag<0||tag>500){toast("Tagesbudget: 0 bis 500 $.",true);return;}
  if(monat==null||monat<0||monat>5000){toast("Monatsbudget: 0 bis 5.000 $.",true);return;}
  if(lim==null||lim<1||lim>1000||lim%1){toast("Aufrufe je Person: ganze Zahl von 1 bis 1.000.",true);return;}
  if(monat<tag&&!await rueckfrage({titel:"Das Monatsbudget ist kleiner als das Tagesbudget.",ja:"Trotzdem speichern",nein:"Abbrechen"}))return;
  try{var r=await sbPub.rpc("ki_einstellungen_setzen",{p_tag:tag,p_monat:monat,p_limit:lim});if(r.error)throw r.error;
    await ladeZentrale();toastOk("Gespeichert");}
  catch(e){toast("Speichern fehlgeschlagen: "+errMsg(e),true);}
}

/* ---------- Konten ---------- */
var ZT_STATUS={offen:["warnp","wartet"],gesperrt:["","gesperrt"],freigegeben:["pos","aktiv"]};
function ztKontenAnsicht(){
  var K=ztKonten(),gruppen=[["offen","Wartet auf Freigabe"],["gesperrt","Gesperrt"],["freigegeben","Freigegeben"]];
  return gruppen.map(function(g){
    var l=K.filter(function(k){return k.status===g[0];});if(!l.length&&g[0]!=="offen")return "";
    return '<div class="sect">'+g[1]+'</div><section class="card">'+(l.length?'<div class="dlist">'+l.map(function(k){
      return '<button class="drow3" data-a="zt-konto" data-id="'+esc(k.user_id)+'"><span class="di">'+ic(k.status==="gesperrt"?"shield":"user",18)+'</span>'+
        '<span class="db"><span class="dn">'+esc(ztName(k))+(k.superadmin?' <span class="pill">Superadmin</span>':"")+(k.logo_rolle?' <span class="pill mut">Logos</span>':"")+'</span>'+
        '<span class="dm">'+(ztName(k)!==k.email?'<span>'+esc(k.email)+'</span>':"")+
          '<span>'+(k.status==="offen"?"seit "+fmtDate(tsTag(k.angelegt_am))+(k.email_bestaetigt?"":" · E-Mail nicht bestätigt")
            :(k.zuletzt_angemeldet?"zuletzt "+fmtDate(String(k.zuletzt_angemeldet).slice(0,10)):"nie angemeldet"))+'</span>'+
          '<span>'+tn(Number(k.haushalte)||0,"{0} Haushalt","{0} Haushalte")+'</span></span></span>'+
        '<span class="go">'+ic("right",16)+'</span></button>';
    }).join("")+'</div>':'<p class="hint" style="margin:0">Niemand wartet auf Freigabe.</p>')+'</section>';
  }).join("");
}
function ztKonto(id){return ztKonten().find(function(k){return k.user_id===id;})||null;}
function ztKontoBlatt(id){
  var k=ztKonto(id);if(!k)return;
  var app=k.app==="alltrack"?"AllTrack":(k.app==="all-home"?"All-Home":"–");
  var knopf=[];
  if(k.status==="offen"){
    knopf.push('<button class="btn" data-a="reg-ja" data-id="'+esc(k.user_id)+'">'+ic("check")+' Freigeben</button>');
    if(!k.superadmin)knopf.push('<button class="btn ghost danger" data-a="reg-nein" data-id="'+esc(k.user_id)+'">Ablehnen und löschen</button>');
  }else{
    if(k.status==="freigegeben"&&!k.superadmin)knopf.push('<button class="btn ghost danger" data-a="zt-sperren" data-id="'+esc(k.user_id)+'" data-k="an">'+ic("shield")+' Sperren</button>');
    if(k.status==="gesperrt")knopf.push('<button class="btn" data-a="zt-sperren" data-id="'+esc(k.user_id)+'" data-k="aus">'+ic("check")+' Entsperren</button>');
    knopf.push('<button class="btn ghost" data-a="zt-logo" data-id="'+esc(k.user_id)+'" data-k="'+(k.logo_rolle?"aus":"an")+'">'+ic("folder")+' '+(k.logo_rolle?"Logo-Pflege entziehen":"Logo-Pflege erlauben")+'</button>');
    knopf.push('<button class="btn ghost" data-a="reg-pw" data-mail="'+esc(k.email)+'">'+ic("link")+' Passwort-Link senden</button>');
  }
  openModal('<h2 class="mhead">'+esc(ztName(k))+'</h2>'+
    '<div class="kvl">'+kv("E-Mail",esc(k.email||"–"))+kv("Status",'<span class="pill '+(ZT_STATUS[k.status]||["",""])[0]+'">'+esc((ZT_STATUS[k.status]||["",k.status])[1])+'</span>')+
      kv("Rollen",esc([k.superadmin?"Superadmin":"",k.logo_rolle?"Logo-Pflege":""].filter(Boolean).join(", ")||"–"))+
      kv("Registriert",fmtDate(tsTag(k.angelegt_am))+(k.app?" · über "+app:""))+
      kv("E-Mail bestätigt",k.email_bestaetigt?"ja":"nein")+
      kv("Zuletzt angemeldet",k.zuletzt_angemeldet?datumZeit(k.zuletzt_angemeldet):"nie")+
      kv("Haushalte",String(Number(k.haushalte)||0))+'</div>'+
    '<div class="factions ztknoepfe">'+knopf.join("")+'<button class="btn ghost" data-a="modal-close">Schließen</button></div>');
}
async function ztSperren(id,an){
  var k=ztKonto(id);if(!k)return;
  if(an&&!await rueckfrage({titel:ztName(k)+" sperren?",text:"Das Konto sieht danach keine Daten mehr und kann keine KI nutzen – in All-Home und AllTrack.",ja:"Sperren",nein:"Abbrechen",gefahr:true}))return;
  try{var r=await sbPub.rpc("konto_sperren",{p_user:id,p_sperren:an});if(r.error)throw r.error;
    closeModal(true);await ladeZentrale();toast(an?"Gesperrt":"Entsperrt",false,null,!an);}
  catch(e){toast((an?"Sperren":"Entsperren")+" fehlgeschlagen: "+errMsg(e),true);}
}
async function ztLogoRolle(id,an){
  try{var r=await sbPub.rpc("logo_rolle_setzen",{p_user:id,p_an:an});if(r.error)throw r.error;
    closeModal(true);await ladeZentrale();toast(an?"Logo-Pflege erlaubt":"Logo-Pflege entzogen",false,null,an);}
  catch(e){toast("Ändern fehlgeschlagen: "+errMsg(e),true);}
}

/* ---------- Haushalte ---------- */
function ztWarnungen(h){
  var w=[],m=h.mitglieder||[];
  if(!m.length)w.push("ohne Mitglieder");else if(!m.some(function(x){return x.admin;}))w.push("ohne Admin");
  if(!(Number(h.dokumente)||Number(h.vertraege)||Number(h.abrechnungen)||Number(h.personen)))w.push("leer");
  if((Number(h.speicher)||0)>200*1048576)w.push("viel Speicher");
  return w;
}
function ztHaushalteAnsicht(){
  var H=ztHaushalte(),ges=H.reduce(function(s,h){return s+(Number(h.speicher)||0);},0);
  return '<section class="card ztbudget"><div class="ztbk"><span>Speicher gesamt</span><b>'+ztBytes(ges)+' <span class="mut">von '+ztBytes(SPEICHER_FREI)+'</span></b></div>'+ztBalken(ges,SPEICHER_FREI)+'</section>'+
    '<div class="sect">'+tn(H.length,"{0} Haushalt","{0} Haushalte")+'</div>'+
    H.map(function(h){
      var w=ztWarnungen(h);
      return '<section class="card ztkarte"><div class="ztkopf"><b>'+esc(h.name||"Haushalt")+'</b>'+w.map(function(x){return '<span class="pill warnp">'+esc(x)+'</span>';}).join("")+'</div>'+
        '<div class="ztzahlen">'+[["Dokumente",h.dokumente],["Verträge",h.vertraege],["Abrechnungen",h.abrechnungen],["Personen",h.personen]].map(function(x){
          return '<div><b>'+num(Number(x[1])||0,0)+'</b><span>'+x[0]+'</span></div>';}).join("")+'</div>'+
        '<div class="ztmeta"><span>'+ztBytes(h.speicher)+'</span><span>angelegt '+fmtDate(tsTag(h.angelegt_am))+'</span>'+
          '<span>aktiv '+fmtDate(tsTag(h.aktiv))+'</span></div>'+
        '<div class="ztmitgl">'+(h.mitglieder||[]).map(function(m){return '<span>'+(m.email?esc(m.email):'<span class="mut">'+t("unbekanntes Konto")+'</span>')+(m.admin?' <span class="pill mut">Admin</span>':"")+'</span>';}).join("")+'</div>'+
      '</section>';
    }).join("");
}

/* ---------- Ereignisse ---------- */
function ztEreignisZeile(e){
  var typ=ZT_TYP[e.typ]||["info","alle"],hh=e.hh?ztHhName(e.hh):null;
  return '<div class="drow3 zte '+(e.stufe==="warn"||e.stufe==="fehler"?e.stufe:"")+'"><span class="di">'+ic(typ[0],18)+'</span><span class="db"><span class="dn">'+esc(e.text||"")+'</span>'+
    '<span class="dm"><span>'+datumZeit(e.t)+'</span>'+(e.von?'<span>'+esc(e.von)+'</span>':"")+(hh?'<span>'+esc(hh)+'</span>':"")+'</span></span></div>';
}
function ztEreignisAnsicht(){
  var f=ZT_ANSICHT.ef,E=ztEreignisse().filter(function(e){return f==="alle"||(ZT_TYP[e.typ]||[])[1]===f;}),g=ztGesehen();
  return '<div class="langrow zttabs ztef">'+ZT_FILTER.map(function(x){return '<button class="lb'+(f===x[0]?" on":"")+'" data-a="zt-ef" data-k="'+x[0]+'">'+x[1]+'</button>';}).join("")+'</div>'+
    (E.length?'<section class="card"><div class="dlist">'+E.slice(0,300).map(function(e){
      var z=ztEreignisZeile(e);return (e.stufe==="warn"||e.stufe==="fehler")&&Date.parse(e.t)>g?z.replace('<span class="dn">','<span class="dn"><span class="pill">neu</span> '):z;
    }).join("")+'</div>'+(E.length>300?'<p class="hint" style="margin:10px 0 0">Die neuesten 300 von '+E.length+'.</p>':"")+'</section>'
     :'<section class="card"><p class="hint" style="margin:0">Keine Ereignisse.</p></section>')+
    '<p class="hint" style="text-align:center;margin-top:12px">Ereignisse werden nach 12 Monaten gelöscht.</p>';
}

/* Umzug zwischen Haushalten ins Protokoll (nach erfolgreichem Umzug, best effort) */
async function umzugMelden(b){
  if(!b||!b.log||!b.log.length||!b.quelle||!b.ziel)return;
  var z={vertraege:0,dokumente:0,abrechnungen:0};
  b.log.forEach(function(x){if(x.typ==="v")z.vertraege++;else if(x.typ==="d")z.dokumente++;else if(x.typ==="n")z.abrechnungen++;});
  try{await sbPub.rpc("umzug_melden",{p_von:b.quelle,p_nach:b.ziel,p_zahlen:z});}catch(e){}
}

/* Eintrag unter Mehr › Verwaltung */
function ztMehrEintrag(){
  var b=ztBudget(),z=ztZahl();
  return '<a class="drow3" href="#/zentrale"><span class="di">'+ic("gauge")+'</span>'+
    '<span class="db"><span class="dn">'+t("Zentrale")+'</span>'+
    '<span class="dm"><span>'+(b?tf("KI heute {0} von {1}",usd(b.heute),usd(b.tag)):t("Konten, KI-Budget, Ereignisse"))+'</span></span></span>'+
    (z?'<span class="pill warnp">'+z+'</span>':"")+'<span class="go">'+ic("right",18)+'</span></a>';
}

/* ================= Nebenkosten-Analyse (KI-Bot) =================
   Bericht über alle Jahre eines Haushalts plus Rückfragen. Die App rechnet alle Zahlen selbst (nkaFakten),
   schickt den abgeschriebenen Text der Abrechnungen und das Gedächtnis mit; die KI deutet, belegt und empfiehlt.
   Was die KI behauptet, prüft die App nach (nkaGeprueft): Zitate müssen im Dokumenttext stehen, Beträge plausibel sein.
   Gespeichert in butler.nk_berichte / nk_fragen / nk_gedaechtnis (alle Mitglieder lesen, Admins oder Urheber löschen). */
var EDGE_NKA="butler-nk-analyse";
var NKA=null;   /* {hh, berichte, fragen, gedaechtnis, texte, fehlend, laedt, fehler, am, laeuft, recherche, uebersetzt} */
/* $ je Million Tokens – nur noch für die Budget-Prüfung vor dem Start, angezeigt wird kein Preis (1.29.0).
   ausTok: gemessen mit fiktiven Testdaten (Opus mittlere Denktiefe ≈ 8.200, Sonnet ≈ 6.800 inkl. Denken) */
var NKA_PREIS={gruendlich:{name:"Maximal",ein:4,aus:20,ausTok:8500},
               schnell:{name:"Gründlich",ein:2,aus:10,ausTok:7000}};
var NKA_ABSCHREIBEN_USD=0.006;   /* je Dokument: Haiku 5.5 seit 30.10.2026 (Haiku 4.5 lag bei 0,045 $ laut ai_calls; 5.5 kostet ein Zehntel, ~30 % mehr Tokens) */
var NKA_PROMPT_ZEICHEN=9500;     /* fester Teil der Anfrage (Rechtsstand, Aufgabe) */
var NKA_START=null;              /* offenes Startblatt: {schaetzung, rest} */

function nkaR(x,d){var f=Math.pow(10,d==null?2:d);return x==null||isNaN(x)?null:Math.round(x*f)/f;}

/* ---------- Laden ---------- */
async function ladeNkAnalyse(neu){
  if(!HH)return;
  var hh=HH.id;
  if(!NKA||NKA.hh!==hh||neu)NKA={hh:hh,berichte:null,fragen:[],gedaechtnis:[],texte:null,fehlend:[],recherche:false,uebersetzt:{}};
  var A=NKA;A.laedt=true;
  try{
    var r=await Promise.all([
      sb.from("nk_berichte").select("id,created_at,user_id,user_email,modell,qualitaet,kosten_usd,lang,stand,bericht").eq("household_id",hh).order("created_at",{ascending:false}).limit(20),
      sb.from("nk_fragen").select("*").eq("household_id",hh).order("created_at",{ascending:true}).limit(400),
      sb.from("nk_gedaechtnis").select("*").eq("household_id",hh).order("created_at",{ascending:true}).limit(200)
    ]);
    r.forEach(function(x){if(x.error)throw x.error;});
    function zeit(x){return Date.parse(x.created_at)||0;}
    A.berichte=(r[0].data||[]).sort(function(a,b){return zeit(b)-zeit(a);});
    A.fragen=(r[1].data||[]).sort(function(a,b){return zeit(a)-zeit(b);});A.gedaechtnis=(r[2].data||[]).sort(function(a,b){return zeit(a)-zeit(b);});A.fehler=null;
  }catch(e){A.fehler=errMsg(e);if(!A.berichte)A.berichte=[];}
  A.am=Date.now();A.laedt=false;
  if(["nebenkosten","nkanalyse"].indexOf(route().name)>=0)render();
}
/* Abgeschriebener Text der Abrechnungsdokumente (nicht in DOCS geladen – zu groß) */
function nkaDokumente(){
  var ids={};nkMitWerten(nkSortiert()).forEach(function(n){ids[n.id]=n;});
  return DOCS.filter(function(d){return d.nk_id&&ids[d.nk_id];});
}
async function nkaTexteLaden(){
  var A=NKA;if(!A)return;
  var doks=nkaDokumente(),ids=doks.map(function(d){return d.id;});
  if(!ids.length){A.texte=[];A.fehlend=[];return;}
  var r=await sb.from("documents").select("id,nk_id,volltext").in("id",ids);
  if(r.error)throw r.error;
  var vt={};(r.data||[]).forEach(function(x){if(x.volltext&&String(x.volltext).trim())vt[x.id]=x.volltext;});
  A.texte=doks.filter(function(d){return vt[d.id];}).map(function(d){return {id:d.id,titel:nkaDokTitel(d),text:vt[d.id]};});
  A.fehlend=doks.filter(function(d){return !vt[d.id];});
}
function nkaDokTitel(d){var n=nkById(d.nk_id);return tf("Abrechnung {0}",n?nkLabel(n):"?")+" – "+docTitel(d);}

/* ---------- Fakten: alles, was die App selbst exakt rechnen kann ---------- */
function nkaArt(alle){
  var c=nkMieteVertrag(null);
  var mieter=!!c||alle.some(function(n){return numOrNull(n.vorauszahlungen)!=null||numOrNull(n.vorauszahlung_neu)!=null||(n.ki&&n.ki.vermieter);});
  return mieter?"mieter":"eigentuemer";
}
function nkaPrognoseBasis(alle){
  if(!alle.length)return null;
  var w=alle.map(function(n){return nkSumme(n)*nkFaktor(n);}),d=[];
  for(var i=Math.max(1,w.length-3);i<w.length;i++)if(w[i-1]>0)d.push((w[i]-w[i-1])/w[i-1]);
  d.sort(function(a,b){return a-b;});
  var trend=d.length?d[Math.floor(d.length/2)]:0;trend=Math.max(-0.1,Math.min(0.25,trend));
  var letzte=w[w.length-1],basis=letzte*(1+trend);
  return {letzter_zeitraum:nkLabel(alle[alle.length-1]),kosten_letzte_12_monate:nkaR(letzte,0),trend_pct:nkaR(trend*100,1),
    erwartete_kosten:nkaR(basis,0),vorauszahlung_monat_vorschlag:Math.ceil(basis/12/5)*5,
    hinweis:"Median der letzten Veränderungen, begrenzt auf -10 bis +25 Prozent"};
}
function nkaFakten(){
  var alle=nkMitWerten(nkSortiert()),c=nkMieteVertrag(null),gr=nkGruppenDaten();
  var jahre=alle.map(function(n){
    var kat=nkKat(n),vor=nkVorgaenger(n,true),ka=vor?nkKat(vor):{},kats={};
    Object.keys(kat).forEach(function(k){
      var d=vor&&ka[k]>0&&nkVergleichbarKat(k,n,vor)?nkDelta(kat[k]*nkFaktor(n),ka[k]*nkFaktor(vor)):null;
      kats[k]={betrag:nkaR(kat[k]),je_m2_monat:nkaR(nkJeM2(kat[k],n),3),spiegel_je_m2:nkSpiegel(k,n),veraenderung_vorjahr_pct:d==null?null:nkaR(d*100,1)};
    });
    var st=nkSteuer(n),sum=nkSumme(n);
    return {label:nkLabel(n),von:n.von,bis:n.bis,monate:nkaR(nkMonate(n),1),vollstaendig:nkVoll(n),
      wohnflaeche:numOrNull(n.wohnflaeche),personen:numOrNull(n.personen),kosten:nkaR(sum),kosten_auf_12_monate:nkaR(sum*nkFaktor(n)),
      je_m2_monat:nkaR(nkJeM2(sum,n),3),vorauszahlungen:numOrNull(n.vorauszahlungen),ergebnis:nkErgebnis(n),
      ergebnis_text:nkErgebnis(n)==null?null:(nkErgebnis(n)>0?"Nachzahlung":"Guthaben"),vorauszahlung_neu_monat:numOrNull(n.vorauszahlung_neu),
      abrechnung_vom:n.erstellt_am||null,erhalten_am:n.zugang_am||null,abrechnungsfrist:nkFristAbrechnung(n),einwaende_bis:nkFristEinwand(n),
      erledigt:!!n.erledigt,vermieter:(n.ki&&n.ki.vermieter)||null,kategorien:kats,
      positionen:nkPos(n).map(function(p){var b=nkBetrag(p),h=numOrNull(p.haus);
        return {bezeichnung:p.bez||"",kategorie:nkKatVon(p),betrag:nkaR(b),hauskosten:h,anteil_pct:h>0?nkaR(b/h*100,2):null,
          schluessel:p.schluessel||null,anteil_text:p.anteil||null,p35a:p.p35a||null,p35a_betrag:numOrNull(p.p35a_betrag)};}),
      heizung:nkHeiz(n),
      app_hinweise:nkPruefen(n).filter(function(x){return x.art!=="gut";}).map(function(x){return {art:x.art,titel:x.titel,text:x.text,betrag:x.betrag||null};}),
      steuer_35a:{dienstleistungen:nkaR(st.dienst),handwerk:nkaR(st.handwerk),ermaessigung:nkaR(st.ermaessigung),geschaetzt:!!st.geschaetzt}};
  });
  /* Positionen über alle Jahre (gleiche Posten, auch in anderer Schreibweise, in einer Zeile wie in der Heatmap) */
  var verlauf=[];
  if(alle.length){
    var M=nkMatrix(alle,gr,alle.length);
    M.kats.forEach(function(K){K.positionen.forEach(function(P){
      var w={};M.spalten.forEach(function(n,i){if(P.roh[i]!=null)w[nkLabel(n)]=nkaR(P.roh[i]);});
      verlauf.push({kategorie:K.k,position:P.name,werte:w});
    });});
  }
  var sp={};Object.keys(NK_KAT).forEach(function(k){if(NK_KAT[k].sp!=null)sp[k]=NK_KAT[k].sp;});
  return {heute:todayISO(),
    haushalt:{name:HH?HH.name:null,art:nkaArt(alle),mietvertrag:c?{anbieter:c.anbieter||null,vorauszahlung_monat:numOrNull((c.details||{}).nebenkosten)}:null},
    kategorien:Object.keys(NK_KAT).map(function(k){return {code:k,name:NK_KAT[k].l};}),
    jahre:jahre,positionsverlauf:verlauf,prognose_basis:nkaPrognoseBasis(alle),
    betriebskostenspiegel:{abrechnungsjahr:NK_SPIEGEL.jahr,gesamt_je_m2_monat:NK_SPIEGEL.gesamt,maximal:NK_SPIEGEL.max,kategorien:sp}};
}
/* Stand der Daten: ändert sich, sobald eine Abrechnung dazukommt oder bearbeitet wird („Neue Daten seit dem letzten Bericht“) */
function nkStand(liste){return liste.map(function(n){return n.id+":"+(n.updated_at||"");}).join("|");}
function nkaStandJetzt(){return nkStand(nkMitWerten(nkSortiert()));}
function nkaGedaechtnisTexte(){return ((NKA&&NKA.gedaechtnis)||[]).map(function(g){return g.text;});}

/* ---------- Kosten vorab ---------- */
function nkaZeichen(){
  var A=NKA||{},s=JSON.stringify(nkaFakten()).length+NKA_PROMPT_ZEICHEN;
  (A.texte||[]).forEach(function(x){s+=Math.min(60000,x.text.length);});
  nkaGedaechtnisTexte().forEach(function(g){s+=g.length+3;});
  return s;
}
/* Tokens grob aus Zeichen (deutsch + JSON ≈ 3,2 Zeichen je Token); Spanne für Ungenauigkeit und Denkaufwand */
function nkaSchaetzung(q,zeichen,fehlend){
  var P=NKA_PREIS[q],ein=zeichen/3.2+(fehlend||0)*2500,usd=(ein*P.ein+P.ausTok*P.aus)/1e6;
  return {usd:usd,von:usd*0.75,bis:usd*1.4,abschreiben:(fehlend||0)*NKA_ABSCHREIBEN_USD};
}

/* ---------- Karte auf der Nebenkosten-Seite (ersetzt die alte KI-Einschätzung) ---------- */
var NKA_AMPEL={gruen:["pos","Unauffällig"],gelb:["warnp","Prüfen"],rot:["bad","Handeln"]};
function nkaKarte(){
  if(!NKA||NKA.hh!==(HH&&HH.id))ladeNkAnalyse();
  var b=NKA&&NKA.berichte&&NKA.berichte[0],veraltet=b&&b.stand!==nkaStandJetzt();
  if(!b)return '<div class="sect">'+t("Nebenkosten-Analyse")+'</div><section class="card nkakarte">'+
    '<p style="margin:0 0 12px">'+t("Bericht über alle Jahre: Entwicklung, Kostentreiber, Prüfpunkte mit Betrag, Prognose – mit Rückfragen.")+'</p>'+
    '<div class="factions"><button class="btn" data-a="nka-start">'+ic("sparkles")+' '+t("Analyse starten")+'</button></div></section>';
  var bb=b.bericht||{},am=NKA_AMPEL[bb.ampel]||NKA_AMPEL.gelb;
  return '<div class="sect">'+t("Nebenkosten-Analyse")+'</div><section class="card nkakarte">'+
    '<div class="nkakopf"><span class="pill '+am[0]+'">'+t(am[1])+'</span><span class="mut">'+datumZeit(b.created_at)+'</span></div>'+
    '<p class="nkakurz">'+esc(bb.kurzfazit||"")+'</p>'+
    (veraltet?'<div class="sug info" style="margin-top:10px"><span class="si">'+ic("refresh")+'</span><div class="sb2"><div class="st">'+t("Neue Daten seit dem letzten Bericht")+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="nka-start">'+t("Aktualisieren")+'</button></div></div></div>':"")+
    '<div class="factions" style="margin-top:12px"><a class="btn'+(veraltet?" ghost":"")+'" href="#/nkanalyse?id='+b.id+'">'+t("Bericht öffnen")+'</a></div></section>';
}

/* ---------- Startblatt: Genauigkeit wählen; Preise und Modelle nur in der Verwaltung (1.29.0) ---------- */
async function nkaStartBlatt(){
  if(!HH||(NKA&&NKA.laeuft))return;
  if(!nkMitWerten(nkSortiert()).length){toast(t("Noch keine Abrechnung mit Werten."),true);return;}
  nkArbeit(t("Daten werden zusammengestellt …"));
  try{
    if(!NKA||NKA.hh!==HH.id||!NKA.berichte)await ladeNkAnalyse();
    await nkaTexteLaden();
  }catch(e){closeModal(true);toast(t("Laden fehlgeschlagen")+": "+errMsg(e),true);return;}
  var rest=null;
  try{var r=await sbPub.rpc("ki_budget_rest");if(!r.error&&r.data)rest=Math.min(Number(r.data.tag),Number(r.data.monat));}catch(e){}
  var z=nkaZeichen(),f=NKA.fehlend.length;
  NKA_START={g:nkaSchaetzung("gruendlich",z,f),s:nkaSchaetzung("schnell",z,f),rest:rest};
  nkaStartZeichnen();
}
function nkaStartZeichnen(){
  var S=NKA_START;if(!S)return;
  var alle=nkMitWerten(nkSortiert()),f=NKA.fehlend.length,txt=NKA.texte.length;
  function knopf(q,s,prim){
    var summe=s.bis+s.abschreiben,zuwenig=S.rest!=null&&summe>S.rest;
    return '<button class="btn'+(prim?"":" ghost")+' full" data-a="nka-los" data-k="'+q+'"'+(zuwenig?" disabled":"")+'>'+esc(t(NKA_PREIS[q].name))+'</button>';
  }
  var knapp=S.rest!=null&&S.s.bis+S.s.abschreiben>S.rest;
  openModal('<h2 class="mhead">'+ic("sparkles")+' '+t("Nebenkosten-Analyse")+'</h2>'+
    '<div class="kvl">'+kv(t("Abrechnungen"),esc(alle.length+" · "+nkLabel(alle[0])+(alle.length>1?" – "+nkLabel(alle[alle.length-1]):"")))+
      kv(t("Dokumente mit Text"),String(txt))+
      (f?kv(t("Einmal abschreiben"),tn(f,"{0} Dokument","{0} Dokumente")):"")+
      kv(t("Gedächtnis"),tn(NKA.gedaechtnis.length,"{0} Eintrag","{0} Einträge"))+'</div>'+
    (knapp?'<div class="sug bad" style="margin:12px 0 0"><span class="si">'+ic("alert")+'</span><div class="sb2"><div class="st">'+t("Das KI-Budget reicht heute nicht mehr")+'</div>'+
      (IST_SUPERADMIN?'<div class="sa"><button class="btn sm" data-a="zt-plus">'+tf("Nur heute +{0} $",ZT_PLUS)+'</button></div>':"")+'</div></div>':"")+
    '<div class="nkaknoepfe"><div class="kil">'+t("Genauigkeit")+'</div>'+knopf("gruendlich",S.g,true)+knopf("schnell",S.s,false)+'</div>'+
    blattZu(t("Abbrechen")));
}

/* ---------- Abschreiben (einmal je Dokument, danach dauerhaft gespeichert) ---------- */
async function nkaAbschreiben(d){
  var bilder=(d.weitere_seiten||[]).length||/^image\//.test(d.mime_type||""),text="";
  if(!bilder){
    var dl=await sb.storage.from(BUCKET).download(d.storage_path);
    if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));
    text=await pdfText(new Uint8Array(await dl.data.arrayBuffer()));
  }else{
    var seiten=await bilderDesDokuments(d),teile=[];
    for(var i=0;i<seiten.length;i+=4){
      var paket=seiten.slice(i,i+4),bl=[],streifen=[];
      for(var j=0;j<paket.length;j++){var st=await textStreifen(paket[j]);streifen.push(st.length);bl=bl.concat(st);}
      var b2=await edgeRuf(EDGE_EXTRACT,{modus:"text",bilder:bilderFuerKi(bl),streifen:streifen,ab:i+1,mimeType:"image/jpeg",lang:curLang});
      teile.push(String(b2.text||"").trim());
    }
    text=teile.filter(Boolean).join("\n\n");
  }
  text=text.trim().slice(0,200000);
  /* auch ohne Text speichern („gelesen, nichts drin“), sonst böte die Dokumente-Seite es immer wieder an */
  var u=await sb.from("documents").update({volltext:text}).eq("id",d.id);if(u.error)throw u.error;
  return text;
}
/* Neue Nebenkosten-Datei: Text gleich im Hintergrund abschreiben (Fehler still – der Bot holt es sonst nach) */
function nkaTextImHintergrund(id,v){
  if(!id||!v||!v.bytes)return;
  if(v.mime==="application/pdf")volltextAusPdf(id,v.bytes);else volltextHolen(id,[v.bytes]);
}

/* ---------- Analyse starten ---------- */
async function nkaLos(q){
  if(!HH||!NKA||NKA.laeuft)return;
  NKA.laeuft=true;closeModal(true);
  var A=NKA,hh=HH.id;
  try{
    /* 1. fehlende Texte abschreiben */
    for(var i=0;i<A.fehlend.length;i++){
      nkArbeit(tf("Dokument {0} von {1} wird abgeschrieben …",i+1,A.fehlend.length));
      try{await nkaAbschreiben(A.fehlend[i]);}
      catch(e){if(nkKiGesperrt(e))throw e;}   /* einzelnes Dokument kaputt: ohne Text weiter */
    }
    if(A.fehlend.length)await nkaTexteLaden();
    /* 2. analysieren */
    nkArbeit(t("Die KI analysiert alle Jahre … (30–120 Sek.)"));
    var fakten=nkaFakten(),vorher=A.berichte[0]?nkaVorherKurz(A.berichte[0].bericht):null;
    var b=await edgeRuf(EDGE_NKA,{modus:"bericht",qualitaet:q,fakten:fakten,texte:A.texte.map(function(x){return {titel:x.titel,text:x.text};}),
      gedaechtnis:nkaGedaechtnisTexte(),vorher:vorher,lang:curLang});
    if(!b.bericht)throw hinweisFehler(t("Nichts erkannt."));
    /* 3. speichern (Bericht + neue Gedächtnis-Einträge) */
    nkArbeitText(t("Wird gespeichert …"));
    var ins=await sb.from("nk_berichte").insert({household_id:hh,modell:b.modell||null,qualitaet:q,kosten_usd:b.kosten_usd||null,lang:b.lang||curLang,
      stand:nkaStandJetzt(),bericht:b.bericht,fakten:fakten}).select("id").single();
    if(ins.error)throw ins.error;
    await nkaMerkenAusBot(b.bericht.gedaechtnis_neu,ins.data.id);
    await ladeNkAnalyse();
    closeModal(true);go("#/nkanalyse?id="+ins.data.id);
    toastOk(t("Bericht erstellt"));
  }catch(x){
    closeModal(true);
    if(nkKiGesperrt(x))nkLeseFehler(x,[],null);
    else if(/546|504|timeout|zeitüberschreitung|non-2xx|failed to fetch/i.test(errMsg(x)))toast(t("Die Analyse hat zu lange gedauert. Bitte „Gründlich“ wählen oder später erneut versuchen."),true);
    else toast(t("Analyse fehlgeschlagen")+": "+errMsg(x),true);
  }finally{A.laeuft=false;}
}
/* Was vom vorigen Bericht für „Seit dem letzten Bericht“ gebraucht wird */
function nkaVorherKurz(b){
  if(!b)return null;
  return {kurzfazit:b.kurzfazit||"",pruefpunkte:(b.pruefpunkte||[]).map(function(p){return {titel:p.titel,betrag:p.betrag,jahr:p.jahr};}),
    todos:(b.todos||[]).map(function(x){return x.text;})};
}
function nkaNorm(s){return String(s||"").toLowerCase().replace(/\s+/g," ").replace(/[„“"'«»]/g,"").trim();}
async function nkaMerkenAusBot(liste,berichtId){
  var da={};nkaGedaechtnisTexte().forEach(function(g){da[nkaNorm(g)]=1;});
  var neu=(Array.isArray(liste)?liste:[]).map(function(x){return String(x||"").trim().slice(0,300);})
    .filter(function(x){return x.length>=2&&!da[nkaNorm(x)]&&(da[nkaNorm(x)]=1);}).slice(0,5);
  if(!neu.length||!HH)return;
  var r=await sb.from("nk_gedaechtnis").insert(neu.map(function(x){return {household_id:HH.id,text:x,quelle:"bot",bericht_id:berichtId||null};}));
  if(r.error)console.warn("Gedächtnis:",errMsg(r.error));
}

/* ---------- Nachprüfen, was die KI schreibt ---------- */
/* Zitat steht (bis auf Leerraum und Groß/klein) im Text eines Dokuments? Lange Zitate: die ersten 60 Zeichen genügen. */
/* Zitat-Abgleich nur über Buchstaben und Ziffern: Tabellenstriche, Zeilenumbrüche und €/EUR aus dem Abschreiben stören nicht */
function nkaKern(s){return String(s||"").toLowerCase().replace(/€/g,"eur").replace(/[^0-9a-zäöüß]+/g,"");}
function nkaBelegOk(beleg,texte,namen){
  var z=nkaKern(beleg);if(z.length<5)return false;
  if(z.length>70)z=z.slice(0,50);
  return (texte||[]).some(function(x){return nkaKern(x.text).indexOf(z)>=0;})||
    (namen||[]).some(function(n){var k=nkaKern(n);return k.length>=5&&(k===z||k.indexOf(z)>=0);});
}
var NKA_STUFE_RUNTER={sicher:"wahrscheinlich",wahrscheinlich:"pruefen",pruefen:"pruefen"};
function nkaGeprueft(b,texte){
  var labels={},sum={},namen=[];nkMitWerten(nkSortiert()).forEach(function(n){labels[nkLabel(n)]=n;sum[nkLabel(n)]=nkSumme(n);
    nkPos(n).forEach(function(p){if(p.bez)namen.push(p.bez);});});
  var maxSumme=Math.max.apply(null,[0].concat(Object.keys(sum).map(function(k){return sum[k];})));
  var mitText=(texte||[]).some(function(x){return String(x.text||"").trim().length>50;});
  var pp=(b.pruefpunkte||[]).map(function(p){
    var x=Object.assign({},p),belegOk=x.beleg?nkaBelegOk(x.beleg,texte,namen):null;
    x.belegOk=belegOk;
    if(x.jahr&&!labels[x.jahr])x.jahr=null;
    if(x.kategorie&&!NK_KAT[x.kategorie])x.kategorie=null;
    var grenze=x.jahr?sum[x.jahr]:maxSumme;
    x.betragOk=x.betrag==null||(Number(x.betrag)>0&&Number(x.betrag)<=grenze*1.001);
    if(!x.betragOk)x.betrag=null;
    if(!NKA_STUFE_RUNTER[x.sicherheit])x.sicherheit="pruefen";
    /* unbelegt = eine Stufe vorsichtiger (nur wenn Text zum Abgleich da ist) */
    if(mitText&&!belegOk)x.sicherheit=NKA_STUFE_RUNTER[x.sicherheit];
    return x;
  }).sort(function(a,c){return (Number(c.betrag)||0)-(Number(a.betrag)||0);});
  var tr=Object.assign({},b.treiber||{});
  var L=Object.keys(labels);
  if(!labels[tr.bis])tr.bis=L[L.length-1];
  if(!labels[tr.von]||tr.von===tr.bis)tr.von=L.length>1?L[L.indexOf(tr.bis)-1]||L[L.length-2]:null;
  tr.punkte=(tr.punkte||[]).filter(function(x){return NK_KAT[x.kategorie];}).map(function(x){return Object.assign({},x,{belegOk:x.beleg?nkaBelegOk(x.beleg,texte,namen):null});});
  var pr=Object.assign({},b.prognose||{}),letzte=L.length?sum[L[L.length-1]]*nkFaktor(labels[L[L.length-1]]):null;
  pr.unsicher=pr.kosten!=null&&letzte>0&&(pr.kosten<letzte*0.5||pr.kosten>letzte*2);
  var todos=(b.todos||[]).map(function(x){return Object.assign({},x,{frist:/^\d{4}-\d{2}-\d{2}$/.test(String(x.frist||""))?x.frist:null});})
    .sort(function(a,c){return (a.frist||"9999")<(c.frist||"9999")?-1:1;});
  var potenzial=pp.filter(function(x){return x.betrag&&x.sicherheit!=="pruefen";}).reduce(function(s,x){return s+Number(x.betrag);},0);
  return Object.assign({},b,{pruefpunkte:pp,treiber:tr,prognose:pr,todos:todos,potenzial:potenzial});
}

/* ---------- Kostentreiber: Veränderung je Kategorie zwischen zwei Zeiträumen (auf 12 Monate) ---------- */
function nkaTreiberDaten(von,bis){
  var a=nkMitWerten(nkSortiert()).find(function(n){return nkLabel(n)===von;}),b=nkMitWerten(nkSortiert()).find(function(n){return nkLabel(n)===bis;});
  if(!a||!b)return null;
  var ka=nkKat(a),kb=nkKat(b),fa=nkFaktor(a),fb=nkFaktor(b),keys={};
  Object.keys(ka).concat(Object.keys(kb)).forEach(function(k){keys[k]=1;});
  var l=Object.keys(keys).map(function(k){return {k:k,diff:(kb[k]||0)*fb-(ka[k]||0)*fa,vergleichbar:nkVergleichbarKat(k,a,b)};})
    .filter(function(x){return Math.abs(x.diff)>=1;}).sort(function(x,y){return Math.abs(y.diff)-Math.abs(x.diff);});
  return {von:a,bis:b,start:nkSumme(a)*fa,ende:nkSumme(b)*fb,zeilen:l};
}
function nkaTreiberHtml(T,punkte){
  if(!T||!T.zeilen.length)return "";
  var max=Math.max.apply(null,T.zeilen.map(function(x){return Math.abs(x.diff);}).concat([1])),diff=T.ende-T.start;
  var urs={};(punkte||[]).forEach(function(p){urs[p.kategorie]=p;});
  return '<div class="nkatr"><div class="nkatrkopf"><span>'+esc(nkLabel(T.von))+' <b>'+eur0(T.start)+'</b></span><span>→</span>'+
      '<span>'+esc(nkLabel(T.bis))+' <b>'+eur0(T.ende)+'</b></span><span class="nkd '+(diff>0?"hoch":"runter")+'">'+(diff>0?"+":"−")+eur0(Math.abs(diff))+'</span></div>'+
    T.zeilen.slice(0,8).map(function(x){
      var w=Math.max(2,Math.round(Math.abs(x.diff)/max*50)),p=urs[x.k];
      return '<div class="nkatrz"><div class="nkatrl"><span>'+sym(NK_KAT[x.k].icon)+' '+esc(t(NK_KAT[x.k].l))+(x.vergleichbar?"":' <span class="mut">*</span>')+'</span>'+
          '<b class="nkd '+(x.diff>0?"hoch":"runter")+'">'+(x.diff>0?"+":"−")+eur0(Math.abs(x.diff))+'</b></div>'+
        '<div class="nkatrbahn"><i class="'+(x.diff>0?"hoch":"runter")+'" style="'+(x.diff>0?"left:50%":"right:50%")+';width:'+w+'%"></i></div>'+
        (p?'<div class="nkatru">'+esc(p.ursache||"")+nkaBelegHtml(p)+'</div>':"")+'</div>';
    }).join("")+
    (T.zeilen.some(function(x){return !x.vergleichbar;})?'<p class="hint" style="margin:6px 0 0">* '+t("nur eingeschränkt vergleichbar (Teilzeitraum)")+'</p>':"")+
  '</div>';
}
function nkaBelegHtml(p){
  if(!p||!p.beleg)return "";
  return '<span class="nkabeleg'+(p.belegOk?" ok":"")+'" translate="no">„'+esc(p.beleg)+'“'+(p.dokument?' <span class="mut">– '+esc(p.dokument)+'</span>':"")+
    (p.belegOk?' <span class="nkabok" title="'+esc(t("Im Dokument gefunden"))+'">'+ic("check",12)+'</span>':' <span class="mut">('+t("nicht im Text gefunden")+')</span>')+'</span>';
}

/* ---------- Ansicht ---------- */
var NKA_SICHER={sicher:["bad","sicher"],wahrscheinlich:["warnp","wahrscheinlich"],pruefen:["mut","prüfen"]};
function viewNkAnalyse(){
  var kopf=zurueck("#/nebenkosten",t("Nebenkosten"))+seitenTitel(t("Nebenkosten-Analyse"));
  if(!HH)return kopf;
  if(!NKA||NKA.hh!==HH.id||(!NKA.laedt&&Date.now()-(NKA.am||0)>15000))ladeNkAnalyse();
  if(!NKA||!NKA.berichte)return kopf+LAEDT_KARTE;
  if(NKA.texte==null&&!NKA.texteLaedt){NKA.texteLaedt=true;nkaTexteLaden().then(function(){NKA.texteLaedt=false;if(route().name==="nkanalyse")render();},function(){NKA.texteLaedt=false;NKA.texte=[];});}
  var id=route().params.id,B=NKA.berichte.find(function(x){return x.id===id;})||NKA.berichte[0];
  if(!B)return kopf+(NKA.fehler?fehlerKarte(NKA.fehler):"")+'<section class="card"><div class="empty"><div class="ei">'+ic("sparkles",28)+'</div>'+
    '<h2>'+t("Noch kein Bericht")+'</h2></div><div class="factions"><button class="btn" data-a="nka-start">'+ic("sparkles")+' '+t("Analyse starten")+'</button></div></section>'+nkaGedaechtnisHtml();
  var roh=NKA.uebersetzt[B.id]||B.bericht||{},b=nkaGeprueft(roh,NKA.texte||[]),am=NKA_AMPEL[b.ampel]||NKA_AMPEL.gelb;
  var veraltet=B.stand!==nkaStandJetzt(),neuester=B.id===NKA.berichte[0].id;
  var alle=nkMitWerten(nkSortiert());
  var sl=b.seit_letztem||{},slDa=(sl.neu||[]).length+(sl.erledigt||[]).length+(sl.offen||[]).length;
  return kopf+(NKA.fehler?fehlerKarte(NKA.fehler):"")+
    '<div class="nkakopf"><span class="pill '+am[0]+'">'+t(am[1])+'</span><span class="mut">'+datumZeit(B.created_at)+'</span>'+
      (B.lang&&B.lang!==curLang&&!NKA.uebersetzt[B.id]?'<button class="btn ghost sm" data-a="nka-uebersetzen" data-id="'+B.id+'">'+ic("globe")+' '+t("Übersetzen")+'</button>':"")+'</div>'+
    (neuester&&veraltet?'<div class="sug info" style="margin-bottom:12px"><span class="si">'+ic("refresh")+'</span><div class="sb2"><div class="st">'+t("Neue Daten seit diesem Bericht")+'</div>'+
      '<div class="sa"><button class="btn sm" data-a="nka-start">'+t("Aktualisieren")+'</button></div></div></div>':"")+
    (!neuester?'<div class="sug info" style="margin-bottom:12px"><span class="si">'+ic("clock")+'</span><div class="sb2"><div class="st">'+t("Älterer Bericht")+'</div>'+
      '<div class="sa"><a class="btn sm ghost" href="#/nkanalyse">'+t("Zum neuesten")+'</a></div></div></div>':"")+
    '<section class="card"><p class="nkafazit">'+esc(b.kurzfazit||"")+'</p>'+
      (b.potenzial>0?'<div class="nkapot">'+ic("euro",16)+' '+tf("Möglicher Betrag zu deinen Gunsten: bis zu {0}",eur0(b.potenzial))+'</div>':"")+'</section>'+
    (slDa?'<div class="sect">'+t("Seit dem letzten Bericht")+'</div><section class="card nkasl">'+
      [["neu","Neu","sparkles"],["erledigt","Erledigt","check"],["offen","Weiterhin offen","clock"]].map(function(x){
        var l=sl[x[0]]||[];return l.length?'<div class="nkasls"><b>'+ic(x[2],14)+' '+t(x[1])+'</b><ul>'+l.map(function(y){return '<li>'+esc(y)+'</li>';}).join("")+'</ul></div>':"";
      }).join("")+'</section>':"")+
    /* Entwicklung */
    '<div class="sect">'+t("Kostenentwicklung")+'</div><section class="card">'+(alle.length?nkSaeulen(alle):"")+
      (b.entwicklung&&b.entwicklung.text?'<p style="margin:12px 0 0">'+esc(b.entwicklung.text)+'</p>':"")+'</section>'+
    (alle.some(function(n){return numOrNull(n.wohnflaeche)>0;})?'<section class="card" style="margin-top:12px">'+nkLinie(alle)+'</section>':"")+
    /* Kostentreiber */
    (b.treiber&&b.treiber.von&&b.treiber.bis?'<div class="sect">'+t("Kostentreiber")+'</div><section class="card">'+
      nkaTreiberHtml(nkaTreiberDaten(b.treiber.von,b.treiber.bis),b.treiber.punkte)+
      (b.treiber.text?'<p style="margin:12px 0 0">'+esc(b.treiber.text)+'</p>':"")+'</section>':"")+
    /* Prüfpunkte */
    '<div class="sect">'+t("Prüfpunkte")+'</div>'+
    (b.pruefpunkte.length?'<div class="nkapps">'+b.pruefpunkte.map(function(p){
      var s=NKA_SICHER[p.sicherheit]||NKA_SICHER.pruefen;
      return '<section class="card nkapp"><div class="nkappk"><b>'+esc(p.titel||"")+'</b>'+(p.betrag?'<span class="nkappb">'+eur(Number(p.betrag))+'</span>':"")+'</div>'+
        '<div class="nkappm"><span class="pill '+s[0]+'">'+t(s[1])+'</span>'+(p.jahr?'<span class="mut">'+esc(p.jahr)+'</span>':"")+
          (p.kategorie?'<span class="mut">'+sym(NK_KAT[p.kategorie].icon)+' '+esc(t(NK_KAT[p.kategorie].l))+'</span>':"")+'</div>'+
        '<p>'+esc(p.text||"")+'</p>'+nkaBelegHtml(p)+
        (/[0-9A-Za-zÄÖÜäöüА-Яа-яЁё]/.test(p.aktion||"")?'<p class="nkaakt">'+ic("right",14)+' '+esc(p.aktion)+'</p>':"")+'</section>';
    }).join("")+'</div>':'<section class="card"><p class="hint" style="margin:0">'+t("Keine Auffälligkeiten.")+'</p></section>')+
    /* Prognose */
    (b.prognose&&(b.prognose.kosten!=null||b.prognose.text)?'<div class="sect">'+t("Prognose")+'</div><section class="card"><div class="kvl">'+
      kv(t("Zeitraum"),esc(b.prognose.zeitraum||"–"))+
      (b.prognose.kosten!=null?kv(t("Erwartete Kosten"),eur0(b.prognose.kosten)+(b.prognose.unsicher?' <span class="pill warnp">'+t("unsicher")+'</span>':"")):"")+
      (b.prognose.vorauszahlung_monat!=null?kv(t("Passende Vorauszahlung"),eur0(b.prognose.vorauszahlung_monat)+" / "+t("Monat")):"")+'</div>'+
      (b.prognose.text?'<p style="margin:10px 0 0">'+esc(b.prognose.text)+'</p>':"")+'</section>':"")+
    /* To-dos */
    (b.todos.length?'<div class="sect">'+t("Nächste Schritte")+'</div><section class="card"><div class="nkatodo">'+b.todos.map(function(x){
      return '<div class="nkatd'+(x.wichtig?" wichtig":"")+'"><span>'+ic(x.wichtig?"alert":"check",16)+'</span><span>'+esc(x.text||"")+
        (x.frist?' <b class="nkafrist">'+t("bis")+' '+fmtDate(x.frist)+'</b>':"")+'</span></div>';
    }).join("")+'</div></section>':"")+
    (b.hinweise?'<p class="hint" style="margin-top:12px">'+esc(b.hinweise)+'</p>':"")+
    '<p class="hint nkafuss">'+esc([t(NKA_PREIS[B.qualitaet==="schnell"?"schnell":"gruendlich"].name),B.user_email||""].filter(Boolean).join(" · "))+'</p>'+
    nkaFragenHtml(B)+nkaGedaechtnisHtml()+nkaAeltereHtml(B);
}
/* Rückfragen zum Bericht */
function nkaFragenHtml(B){
  var l=NKA.fragen.filter(function(f){return f.bericht_id===B.id;});
  return '<div class="sect">'+t("Rückfragen")+'</div>'+
    (l.length?'<div class="nkafragen">'+l.map(function(f){
      var a=f.antwort||{},darf=ichAdmin(HH.id)||(me&&f.user_id===me.id);
      return '<section class="card nkafr"><div class="nkafq"><b>'+esc(f.frage)+'</b>'+
          (darf?'<button class="ibtn" data-a="nka-fdel" data-id="'+f.id+'" aria-label="'+esc(t("Rückfrage löschen"))+'">'+ic("trash",16)+'</button>':"")+'</div>'+
        '<div class="nkaant">'+nkaAbsatz(a.text||"")+'</div>'+
        ((a.belege||[]).length?'<div class="nkabelege">'+a.belege.map(function(x){return '<span class="nkabeleg ok" translate="no">„'+esc(x.zitat)+'“ <span class="mut">– '+esc(x.dokument||"")+'</span></span>';}).join("")+'</div>':"")+
        (nkaQuellen(a).length?'<div class="nkaquellen">'+nkaQuellen(a).map(function(x){return '<a href="'+esc(x.url)+'" target="_blank" rel="noopener noreferrer">'+ic("link",12)+' '+esc(x.titel)+'</a>';}).join("")+'</div>':"")+
        '<div class="mut nkafm">'+esc([datumZeit(f.created_at),f.user_email||"",f.recherche?t("mit Recherche"):""].filter(Boolean).join(" · "))+'</div></section>';
    }).join("")+'</div>':"")+
    '<section class="card"><form id="nkaFrage" novalidate>'+
      '<textarea class="inp" id="nka_frage" rows="3" maxlength="2000" placeholder="'+esc(t("z. B. Warum ist die Heizung so gestiegen? · Schreib mir einen Widerspruch"))+'" aria-label="'+esc(t("Rückfrage"))+'"></textarea>'+
      '<label class="chk nkarech"><input type="checkbox" id="nka_recherche"'+(NKA.recherche?" checked":"")+'> '+t("mit Internet-Recherche")+'</label>'+
      '<div class="factions"><button class="btn" type="submit">'+ic("sparkles")+' '+t("Fragen")+'</button></div>'+
    '</form></section>';
}
/* Antworttext: Absätze und Aufzählungen, sonst nur Text */
/* Web-Quellen der Recherche: nur echte http(s)-Adressen verlinken */
function nkaQuellen(a){return (a&&Array.isArray(a.quellen)?a.quellen:[]).filter(function(x){return x&&/^https?:\/\//i.test(String(x.url||""));});}
function nkaFett(s){return esc(s).replace(/\*\*([^*]+)\*\*/g,"<b>$1</b>").replace(/\*/g,"");}
function nkaAbsatz(txt){
  txt=String(txt||"").replace(/^\s*#{1,6}\s+/gm,"").replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/gm,"");
  return txt.split(/\n{2,}/).filter(function(a){return a.trim();}).map(function(abs){
    var z=abs.split("\n");
    if(z.every(function(x){return /^\s*([-*•]|\d+[.)])\s+/.test(x);}))return '<ul>'+z.map(function(x){return '<li>'+nkaFett(x.replace(/^\s*([-*•]|\d+[.)])\s+/,""))+'</li>';}).join("")+'</ul>';
    return '<p>'+z.map(nkaFett).join("<br>")+'</p>';
  }).join("");
}
function nkaGedaechtnisHtml(){
  var G=NKA.gedaechtnis||[];
  return '<div class="sect">'+t("Was der Bot weiß")+'</div><section class="card">'+
    (G.length?'<div class="dlist">'+G.map(function(g){
      var darf=ichAdmin(HH.id)||(me&&g.user_id===me.id);
      return '<div class="drow3"><span class="di">'+ic(g.quelle==="bot"?"sparkles":"user",16)+'</span><span class="db"><span class="dn nkagt">'+esc(g.text)+'</span>'+
        '<span class="dm">'+(g.created_at?'<span>'+fmtDate(tsTag(g.created_at))+'</span>':"")+'<span>'+esc(g.quelle==="bot"?t("von der KI"):(g.user_email||""))+'</span></span></span>'+
        (darf?'<button class="ibtn" data-a="nka-gdel" data-id="'+g.id+'" aria-label="'+esc(t("Eintrag löschen"))+'">'+ic("trash",16)+'</button>':"")+'</div>';
    }).join("")+'</div>':'<p class="hint" style="margin:0 0 10px">'+t("Noch nichts gemerkt.")+'</p>')+
    '<form id="nkaMerken" class="nkamerk" novalidate><input class="inp" id="nka_merken" maxlength="300" placeholder="'+esc(t("Merk dir: …"))+'" aria-label="'+esc(t("Merk dir"))+'">'+
      '<button class="btn sm" type="submit">'+ic("plus")+' '+t("Merken")+'</button></form></section>';
}
function nkaAeltereHtml(B){
  var l=NKA.berichte;if(l.length<2)return "";
  return '<div class="sect">'+t("Alle Berichte")+'</div><section class="card"><div class="dlist">'+l.map(function(x){
    var am=NKA_AMPEL[(x.bericht||{}).ampel]||NKA_AMPEL.gelb,darf=ichAdmin(HH.id)||(me&&x.user_id===me.id);
    return '<div class="drow3'+(x.id===B.id?" on":"")+'"><a class="db" href="#/nkanalyse?id='+x.id+'"><span class="dn">'+datumZeit(x.created_at)+' <span class="pill '+am[0]+'">'+t(am[1])+'</span></span>'+
      '<span class="dm"><span>'+esc(t(NKA_PREIS[x.qualitaet==="schnell"?"schnell":"gruendlich"].name))+'</span></span></a>'+
      (darf?'<button class="ibtn" data-a="nka-del" data-id="'+x.id+'" aria-label="'+esc(t("Bericht löschen"))+'">'+ic("trash",16)+'</button>':"")+'</div>';
  }).join("")+'</div></section>';
}

/* ---------- Rückfrage ---------- */
async function nkaFragen(){
  if(!HH||!NKA||NKA.laeuft)return;
  var frage=val("nka_frage").trim();if(!frage){var e=$("#nka_frage");if(e)e.focus();return;}
  var id=route().params.id,B=NKA.berichte.find(function(x){return x.id===id;})||NKA.berichte[0];if(!B)return;
  NKA.recherche=!!($("#nka_recherche")&&$("#nka_recherche").checked);
  NKA.laeuft=true;nkArbeit(NKA.recherche?t("Die KI recherchiert und antwortet … (20–90 Sek.)"):t("Die KI antwortet … (10–40 Sek.)"));
  try{
    if(NKA.texte==null)await nkaTexteLaden();
    var verlauf=NKA.fragen.filter(function(f){return f.bericht_id===B.id;}).slice(-6).map(function(f){return {frage:f.frage,antwort:(f.antwort||{}).text||""};});
    var b=await edgeRuf(EDGE_NKA,{modus:"frage",qualitaet:B.qualitaet||"gruendlich",frage:frage,recherche:NKA.recherche,fakten:nkaFakten(),
      texte:(NKA.texte||[]).map(function(x){return {titel:x.titel,text:x.text};}),gedaechtnis:nkaGedaechtnisTexte(),bericht:B.bericht,verlauf:verlauf,lang:curLang});
    if(!b.antwort)throw new Error(t("Keine Antwort erhalten."));
    var ins=await sb.from("nk_fragen").insert({household_id:HH.id,bericht_id:B.id,frage:frage,antwort:b.antwort,modell:b.modell||null,kosten_usd:b.kosten_usd||null,recherche:NKA.recherche});
    if(ins.error)throw ins.error;
    await nkaMerkenAusBot(b.antwort.merken,B.id);
    await ladeNkAnalyse();closeModal(true);
    var y=document.querySelector(".nkafragen");if(y)y.lastElementChild&&y.lastElementChild.scrollIntoView({block:"start"});
  }catch(x){closeModal(true);if(nkKiGesperrt(x))nkLeseFehler(x,[],null);else toast(t("Rückfrage fehlgeschlagen")+": "+errMsg(x),true);}
  finally{NKA.laeuft=false;}
}
async function nkaMerken(){
  var txt=val("nka_merken").trim().slice(0,300);if(txt.length<2||!HH)return;
  try{var r=await sb.from("nk_gedaechtnis").insert({household_id:HH.id,text:txt,quelle:"nutzer"});if(r.error)throw r.error;
    await ladeNkAnalyse();toastOk(t("Gemerkt"));}
  catch(e){toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);}
}
async function nkaLoeschen(tabelle,id,frage){
  if(!await rueckfrage({titel:frage,ja:t("Löschen"),gefahr:true}))return;
  try{var r=await sb.from(tabelle).delete().eq("id",id).select("id");geschrieben(r,t("Es wurde nichts gelöscht – fehlende Berechtigung?"));
    await ladeNkAnalyse();
    if(tabelle==="nk_berichte"&&route().params.id===id)location.replace("#/nkanalyse");
    toast(t("Gelöscht"));}
  catch(e){toast(t("Löschen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* Bericht in die eigene Sprache übersetzen (nur für diese Sitzung) */
async function nkaUebersetzen(id){
  var B=(NKA.berichte||[]).find(function(x){return x.id===id;});if(!B)return;
  var kopie=JSON.parse(JSON.stringify(B.bericht||{})),zitate=[];
  function weg(o){if(o&&o.beleg){zitate.push([o,o.beleg,o.dokument]);o.beleg="#"+(zitate.length-1);o.dokument=null;}}
  (kopie.pruefpunkte||[]).forEach(weg);((kopie.treiber||{}).punkte||[]).forEach(weg);
  try{var b=await edgeRuf("butler-translate",{texte:kopie,ziel:curLang,quelle:B.lang||"de",level:"basic"});
    if(!b.uebersetzung)throw hinweisFehler(t("Nichts erkannt."));
    var u=b.uebersetzung;
    function zurueckLegen(o){var m=o&&/^#(\d+)$/.exec(String(o.beleg||""));if(m&&zitate[+m[1]]){o.beleg=zitate[+m[1]][1];o.dokument=zitate[+m[1]][2];}}
    (u.pruefpunkte||[]).forEach(zurueckLegen);((u.treiber||{}).punkte||[]).forEach(zurueckLegen);
    NKA.uebersetzt[id]=u;render();}
  catch(e){toast(t("Übersetzen fehlgeschlagen")+": "+errMsg(e),true);}
}

/* ================= Android-App =================
   Die App (android-app/ im Repo) lädt genau diese Seite und reicht über
   Capacitor native Funktionen herein (Plugin „AllHome“, App, LocalNotifications,
   SystemBars). Im Browser gibt es window.Capacitor nicht – dort bleibt hier
   alles stumm. Neue Web-Funktionen brauchen deshalb keine neue APK; eine
   neue APK nur, wenn sich am nativen Teil etwas ändert. */
var APP=null;              /* AllHome.info(): version, code, sperre, sperreMoeglich, schutz, eingerichtet */
var APP_UPDATE=null;       /* android-app.json: version, code, mindest, url, sha256, groesse */
var APP_UPDATE_AM=0;
var APP_UPD=null;          /* laufendes Update: {geladen, gesamt} */
var APP_ZIEL=null;         /* Sprung (Verknüpfung, Erinnerung), bis die Daten geladen sind */
var APP_SCAN_FEHLT=false;  /* Google-Scanner fehlt → eigener Scanner */
var APP_EINRICHTEN_GEZEIGT=false;
var APP_ERINNERN_KEY="ah_app_erinnerungen";
var APP_PLAN_AM=0;
var APP_GETEILT_LAEUFT=false;
/* Öffentlicher Download-Link – zeigt immer auf die neueste veröffentlichte Version, ohne GitHub-Konto */
var APP_LINK="https://github.com/slizex/all-home/releases/latest/download/all-home.apk";

function istApp(){
  try{return !!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform()&&Capacitor.Plugins&&Capacitor.Plugins.AllHome);}
  catch(e){return false;}
}
function appP(n){try{return (window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins[n])||null;}catch(e){return null;}}
function appFehler(e){return t(errMsg(e));}

/* ---- Base64 ↔ Blob (die Brücke kennt nur Text) ---- */
function blobBase64(blob){
  return new Promise(function(ok,nein){
    var r=new FileReader();
    r.onload=function(){var s=String(r.result||"");ok(s.slice(s.indexOf(",")+1));};
    r.onerror=function(){nein(r.error||new Error(t("Datei konnte nicht gelesen werden.")));};
    r.readAsDataURL(blob);
  });
}
function base64Blob(b64,mime){
  var bin=atob(b64||""),n=bin.length,b=new Uint8Array(n);
  for(var i=0;i<n;i++)b[i]=bin.charCodeAt(i);
  return new Blob([b],{type:mime||"application/octet-stream"});
}

/* ================= Start ================= */
async function appStart(){
  if(!istApp()){appUpdatePruefen(true);return;}   /* Browser: nur die Versionsangabe für den Download-Block */
  document.documentElement.classList.add("in-app");
  var A=appP("AllHome");
  try{APP=await A.info();}catch(e){APP={};}
  A.addListener("geteilt",function(){geteiltAbholen();});
  A.addListener("updateFortschritt",function(p){appUpdateFortschritt(p);});
  var Ap=appP("App");
  if(Ap){
    Ap.addListener("backButton",appZurueck);
    Ap.addListener("appUrlOpen",function(d){appLink(d&&d.url);});
    Ap.addListener("resume",appWiederDa);
  }
  var LN=appP("LocalNotifications");
  if(LN)LN.addListener("localNotificationActionPerformed",function(a){
    var x=a&&a.notification&&a.notification.extra;
    if(x&&x.href)appSprung(x.href,x.hh||null);
  });
  systemLeisten();
  appUpdatePruefen(true);
  if(!me||booting)render();   /* Versionszeile auf der Anmeldeseite */
}
/* Nach dem Laden der Daten (starteSitzung): Sprungziel, Geteiltes, Einrichtung, Erinnerungen */
function appNachLaden(){
  if(!istApp()||!me)return;
  if(APP_ZIEL){var z=APP_ZIEL;APP_ZIEL=null;appSprung(z.href,z.hh);}
  geteiltAbholen();
  appEinrichtenZeigen();
  erinnerungenPlanen();
}
function appWiederDa(){
  if(!istApp())return;
  frischZurueck();
  appUpdatePruefen(false);
  if(me&&!booting&&Date.now()-APP_PLAN_AM>10*60*1000)erinnerungenPlanen();
}
/* Statusleiste passend zu Hell/Dunkel der App (nicht des Handys) */
function systemLeisten(){
  var S=appP("SystemBars");if(!S||!istApp())return;
  var dunkel=(dhAktiv()?DH.leisteDunkel():isDark())||document.body.classList.contains("scan-open");
  try{S.setStyle({style:dunkel?"DARK":"LIGHT"});}catch(e){}
}

/* ---- Zurück-Taste: erst Ansicht/Blatt/Scanner schließen, dann eine Seite zurück, am Start minimieren ---- */
function appZurueck(){
  if(RUECKFRAGE){rueckfrageZu(false);return;}
  if(APP_ANSICHT){ansichtZu();return;}
  var m=$("#modal");if(m&&!m.hidden){closeModal();return;}
  if(SCAN){scanZurueck();return;}
  if(dhAktiv()&&DH.zurueck())return;   /* offenes Dach zuerst schließen */
  var h=location.hash||"";
  if(h&&h!=="#/start"&&h!=="#/"){if(window.history.length>1)window.history.back();else go("#/start");return;}
  var Ap=appP("App");if(Ap&&Ap.minimizeApp)Ap.minimizeApp();
}
/* allhome://scan (Verknüpfung „Scannen“ am App-Symbol) und allhome://start (AllTrack „Zu All-Home“, ab App 1.0.6) */
function appLink(url){
  if(!url)return;
  if(/^allhome:\/\/scan/i.test(url))appSprung("#/scan",null);
  else if(/^allhome:\/\/start/i.test(url))appSprung("#/start",null);
}
async function appSprung(href,hh){
  if(!href||href.charAt(0)!=="#")return;
  if(!me||booting||!HH){APP_ZIEL={href:href,hh:hh};return;}
  if(hh&&HH.id!==hh&&hausById(hh))await haushaltSetzen(hh);
  /* Dokument-Ansicht, Rückfrage und Blatt zuerst schließen – auch wenn die Seite schon dieselbe ist (1.32.0) */
  if(APP_ANSICHT)ansichtZu();
  rueckfrageZu(false);closeModal(true);
  if(href==="#/scan")scanStart({});
  else go(href);
}

/* ================= Einrichtung (einmal je Gerät) ================= */
function appEinrichtenZeigen(){
  if(!istApp()||!APP||APP.eingerichtet||APP_EINRICHTEN_GEZEIGT||freigabeFehlt())return;
  APP_EINRICHTEN_GEZEIGT=true;
  openModal('<h2 class="mhead">'+ic("lock")+' '+t("App einrichten")+'</h2>'+
    '<div class="pickliste">'+
      appWahl("app-e-sperre",APP.sperreMoeglich,t("Mit Fingerabdruck schützen"),
        APP.sperreMoeglich?t("Fingerabdruck, Gesicht oder Geräte-PIN"):t("Erst eine Bildschirmsperre am Handy einrichten"),!APP.sperreMoeglich)+
      appWahl("app-e-erinnern",true,t("Erinnerungen"),t("Fristen und Termine · 30 und 7 Tage vorher, am letzten Tag"),false)+
    '</div>'+
    '<div class="factions"><button class="btn lg full" data-a="app-einrichten-ok">'+t("Fertig")+'</button></div>');
}
function appWahl(a,an,titel,text,aus){
  return '<button class="artpick'+(an?" on":"")+'" data-a="'+a+'" aria-pressed="'+!!an+'"'+(aus?' disabled':'')+'>'+
    '<span class="pn">'+esc(titel)+'<span class="ps">'+esc(text)+'</span></span>'+
    '<span class="ck">'+ic("check",14)+'</span></button>';
}
async function appEinrichtenFertig(){
  var sp=$('[data-a="app-e-sperre"]'),er=$('[data-a="app-e-erinnern"]');
  var sperre=!!(sp&&sp.classList.contains("on")&&!sp.disabled),erinnern=!!(er&&er.classList.contains("on"));
  var A=appP("AllHome");
  if(sperre){try{var r=await A.sperreSetzen({an:true});APP.sperre=!!(r&&r.an);}catch(e){}}
  if(erinnern)await erinnerungenSchalten(true,true);
  try{await A.eingerichtet();}catch(e){}
  APP.eingerichtet=true;
  closeModal();
}

/* ================= Einstellungen in „Mehr“ ================= */
function appMehrBlock(){
  if(istApp()&&APP){
    var neu=APP_UPDATE&&APP_UPDATE.code>(APP.code||0);
    return '<div class="mgrp">'+t("App")+'</div>'+
      '<section class="card"><div class="pickliste">'+
        appWahl("app-sperre",APP.sperre,t("App-Sperre"),
          APP.sperreMoeglich?t("Fingerabdruck, Gesicht oder Geräte-PIN · nach 5 Minuten im Hintergrund"):t("Erst eine Bildschirmsperre am Handy einrichten"),!APP.sperreMoeglich&&!APP.sperre)+
        appWahl("app-schutz",APP.schutz!==false,t("Bildschirmschutz"),t("Keine Screenshots, keine Vorschau in der App-Übersicht"),false)+
        appWahl("app-erinnern",erinnerungenAn(),t("Erinnerungen"),t("Fristen und Termine · 30 und 7 Tage vorher, am letzten Tag · 9 Uhr"),false)+
      '</div>'+
      '<div class="kvr" style="margin-top:12px"><span class="kk">'+t("App-Version")+'</span><span class="kw">'+esc(APP.version||"?")+'</span></div>'+
      (neu?'<button class="btn full" style="margin-top:10px" data-a="app-update">'+ic("download")+' '+tf("Auf {0} aktualisieren",esc(APP_UPDATE.version))+'</button>':"")+
      appDownloadHtml()+
      '</section>';
  }
  return '<div class="mgrp">'+t("App")+'</div>'+
    '<section class="card"><div class="appdl-kopf"><span class="di">'+ic("download")+'</span>'+
      '<span class="db"><span class="dn">'+t("Android-App")+'</span>'+
      '<span class="dm">'+(APP_UPDATE&&APP_UPDATE.version?tf("Version {0}",esc(APP_UPDATE.version))+' · ':'')+t("für Android-Handys")+'</span></span></div>'+
      appDownloadHtml()+'</section>';
}
/* Download-Link: sichtbar, herunterladen, teilen (oder kopieren, wo es keinen Teilen-Dialog gibt) */
function appDownloadHtml(){
  var teilbar=teilenMoeglich();
  return '<div class="appdl">'+
    '<div class="appdl-l"><span class="kk">'+t("Download-Link")+'</span>'+
      '<span class="appdl-url">'+esc(APP_LINK.replace(/^https:\/\//,"")).replace(/\//g,"/<wbr>")+'</span></div>'+
    '<div class="appdl-k">'+
      /* in der App ist „Aktualisieren“ der Hauptknopf, im Browser das Herunterladen */
      '<a class="btn sm'+(istApp()?" ghost":"")+'" href="'+esc(APP_LINK)+'" target="_blank" rel="noopener">'+ic("download")+' '+t("Herunterladen")+'</a>'+
      '<button class="btn sm ghost" data-a="app-link-teilen">'+ic(teilbar?"share":"copy")+' '+(teilbar?t("Link teilen"):t("Link kopieren"))+'</button>'+
    '</div></div>';
}
function appLinkText(){return t("All-Home für Android – herunterladen und installieren:")+"\n"+APP_LINK;}
async function appSperreUmschalten(){
  var A=appP("AllHome");if(!A||!APP)return;
  try{
    var r=await A.sperreSetzen({an:!APP.sperre});
    APP.sperre=!!(r&&r.an);
    if(r&&r.grund==="nicht-moeglich")toast(t("Erst eine Bildschirmsperre am Handy einrichten."),true);
    else toast(APP.sperre?t("App-Sperre an"):t("App-Sperre aus"));
  }catch(e){toast(appFehler(e),true);}
  render();
}
async function appSchutzUmschalten(){
  var A=appP("AllHome");if(!A||!APP)return;
  try{var r=await A.schutzSetzen({an:APP.schutz===false});APP.schutz=!!(r&&r.an);
    toast(APP.schutz?t("Bildschirmschutz an"):t("Bildschirmschutz aus"));}
  catch(e){toast(appFehler(e),true);}
  render();
}

/* ================= App-Update ================= */
async function appUpdatePruefen(sofort){
  if(!sofort&&Date.now()-APP_UPDATE_AM<6*3600*1000)return;
  APP_UPDATE_AM=Date.now();
  try{
    var r=await fetch("android-app.json?t="+Date.now(),{cache:"no-store"});
    if(!r.ok)return;
    var j=await r.json();
    if(!j||!(j.code>0)||!/^https:\/\/github\.com\/slizex\/all-home\/releases\/download\//.test(String(j.url||"")))return;
    var vorher=APP_UPDATE?APP_UPDATE.code:0;
    APP_UPDATE={version:String(j.version||""),code:+j.code,mindest:+j.mindest||0,url:String(j.url),sha256:String(j.sha256||""),groesse:+j.groesse||0};
    if(APP_UPDATE.code!==vorher&&$("#root"))render();
  }catch(e){}
}
function appUpdatePflicht(){return !!(istApp()&&APP&&APP.code&&APP_UPDATE&&APP.code<APP_UPDATE.mindest);}
function appUpdateFrei(){return !!(istApp()&&APP&&APP.code&&APP_UPDATE&&APP_UPDATE.code>APP.code);}
/* Karte oben auf der Startseite */
function appUpdateKarte(){
  if(!appUpdateFrei())return "";
  return '<section class="card appupd"><div class="appupd-z"><span class="di">'+ic("download")+'</span>'+
    '<span class="db"><span class="dn">'+t("Neue App-Version")+'</span><span class="dm" id="appUpdStand">'+
      (APP_UPD?appUpdText():tf("{0} statt {1}",esc(APP_UPDATE.version),esc(APP.version||"?")))+'</span></span></div>'+
    '<button class="btn sm" data-a="app-update"'+(APP_UPD?' disabled':'')+'>'+(APP_UPD?t("Lädt …"):t("Aktualisieren"))+'</button></section>';
}
/* Website braucht eine neuere Hülle: nur noch das Update */
function appPflichtHtml(){
  return '<div class="auth"><div class="authc"><img class="logo" src="icon.svg?v=3" alt="">'+
    '<h1>'+t("App-Update nötig")+'</h1><p>'+tf("Diese Version ({0}) wird nicht mehr unterstützt.",esc(APP.version||"?"))+'</p>'+
    '<p class="mut" id="appUpdStand">'+(APP_UPD?appUpdText():"")+'</p>'+
    '<button class="btn lg full" data-a="app-update"'+(APP_UPD?' disabled':'')+'>'+(APP_UPD?t("Lädt …"):tf("Auf {0} aktualisieren",esc(APP_UPDATE.version)))+'</button>'+
  '</div></div>';
}
function appUpdText(){
  if(!APP_UPD)return "";
  var g=APP_UPD.gesamt||APP_UPDATE.groesse||0;
  return esc(APP_UPDATE.version)+(g>0?" · "+Math.min(100,Math.round(APP_UPD.geladen*100/g))+" %":"");
}
function appUpdateFortschritt(p){
  if(!APP_UPD)return;
  APP_UPD.geladen=+(p&&p.geladen)||0;if(p&&p.gesamt>0)APP_UPD.gesamt=+p.gesamt;
  var e=$("#appUpdStand");if(e)e.textContent=appUpdText();
}
async function appAktualisieren(){
  if(!APP_UPDATE||APP_UPD)return;
  var A=appP("AllHome");if(!A)return;
  APP_UPD={geladen:0,gesamt:APP_UPDATE.groesse||0};render();
  try{
    var r=await A.appAktualisieren({url:APP_UPDATE.url,sha256:APP_UPDATE.sha256});
    if(r&&r.status==="keine-erlaubnis")toast(t("Ohne die Erlaubnis „Apps installieren“ geht es nicht – bitte erneut tippen und erlauben."),true);
  }catch(e){toast(appFehler(e),true);}
  APP_UPD=null;render();
}

/* ================= Teilen an All-Home =================
   Jede App kann Dateien an All-Home schicken – hochgeladen (und von der KI gelesen)
   wird erst, wenn man es hier bestätigt. */
var APP_GETEILT=null;   /* Liste, über die gerade gefragt wird */
function groesseTxt(b){return b>=1048576?num(b/1048576,1)+" MB":Math.max(1,Math.round((b||0)/1024))+" KB";}
async function geteiltAbholen(){
  if(!istApp()||APP_GETEILT_LAEUFT)return;
  if(!me||booting||!HH||freigabeFehlt())return;   /* nach dem Laden ruft appNachLaden erneut */
  var m=$("#modal");if(APP_GETEILT&&m&&!m.hidden)return;
  try{
    var l=await appP("AllHome").geteilteDateien(),liste=(l&&l.dateien)||[];
    if(!liste.length)return;
    APP_GETEILT=liste;
    if(SCAN)scannerAus();
    openModal('<h2 class="mhead">'+ic("download")+' '+esc(tn(liste.length,"Eine Datei von einer anderen App","{0} Dateien von einer anderen App"))+'</h2>'+
      '<div class="card" style="margin:0 0 14px">'+liste.map(function(x){
        return '<div class="kvr"><span class="kk">'+esc(x.name||t("Datei"))+'</span><span class="kw">'+esc(groesseTxt(x.groesse))+'</span></div>';
      }).join("")+'</div>'+
      '<p class="mut" style="margin:0 0 14px">'+esc(tf("Hinzufügen zu „{0}“",HH.name||t("Haushalt")))+'</p>'+
      '<div class="factions"><button class="btn lg full" data-a="geteilt-ja">'+t("Hinzufügen")+'</button>'+
      '<button class="btn ghost full" data-a="geteilt-nein">'+t("Verwerfen")+'</button></div>');
  }catch(e){toast(appFehler(e),true);}
}
async function geteiltVerwerfen(){
  APP_GETEILT=null;
  try{await appP("AllHome").geteiltFertig();}catch(e){}
  closeModal();toast(t("Verworfen"));
}
async function geteiltHochladen(){
  var liste=APP_GETEILT;if(!liste||APP_GETEILT_LAEUFT)return;
  var A=appP("AllHome");
  APP_GETEILT_LAEUFT=true;
  try{
    if(IMPORT.laeuft){toast(t("Es läuft bereits ein Import."),true);return;}
    var dateien=[];
    for(var i=0;i<liste.length;i++){
      var d=await A.geteilteDatei({i:liste[i].i});
      dateien.push(new File([base64Blob(d.daten,d.mime)],d.name||t("Datei"),{type:d.mime}));
    }
    await A.geteiltFertig();
    APP_GETEILT=null;
    closeModal(true);
    go("#/neu");
    dateienVerarbeiten(dateien,{});
  }catch(e){toast(appFehler(e),true);}
  finally{APP_GETEILT_LAEUFT=false;}
}

/* ================= AllTrack-App öffnen (ab 1.14.1) =================
   Die AllTrack-App (de.slizex.alltrack) meldet sich für alltrack://start. Ist sie installiert, geht
   All-Home in den Hintergrund. Sonst passiert nichts (Capacitor fängt das ab) – dann nach 1,5 s die
   Seite, die die App wie jede fremde Seite an den Browser weiterreicht. Nur Web, keine neue APK. */
function allTrackOeffnen(ziel){
  var weg=false,seite=new URL(ziel||ALLTRACK_URL,location.href).href;   /* vor dem Sprung auflösen */
  function fort(){if(document.visibilityState==="hidden")weg=true;}
  document.addEventListener("visibilitychange",fort);
  location.href="alltrack://start";
  setTimeout(function(){
    document.removeEventListener("visibilitychange",fort);
    if(!weg)location.href=seite;
  },1500);
}

/* ================= Text/Link teilen ================= */
function teilenMoeglich(){
  var A=appP("AllHome");
  return !!((istApp()&&A&&A.textTeilen)||(!istApp()&&navigator.share));
}

/* ================= Dateien: Speichern unter / Öffnen mit / Teilen ================= */
async function appSpeichern(blob,name){
  var A=appP("AllHome");
  try{
    var r=await A.dateiSpeichern({name:name,mime:(blob.type||"application/octet-stream").split(";")[0],daten:await blobBase64(blob)});
    if(r&&r.gespeichert)toastOk(t("Gespeichert"));
  }catch(e){toast(appFehler(e),true);}
}
async function appWeitergeben(blob,name,art){
  var A=appP("AllHome");
  try{await A.dateiWeitergeben({name:name,mime:(blob.type||"application/octet-stream").split(";")[0],daten:await blobBase64(blob),art:art});}
  catch(e){toast(appFehler(e),true);}
}
/* Mehrseitige Bild-Dokumente: aktuelle Seite an eine andere App */
async function appBildWeitergeben(url,name){
  try{
    var r=await fetch(url);if(!r.ok)throw new Error(t("Datei konnte nicht geladen werden."));
    var b=await r.blob();
    await appWeitergeben(b,name,"oeffnen");
  }catch(e){toast(appFehler(e),true);}
}

/* ================= Dokument-Ansicht in der App =================
   PDFs zeichnet Androids eigener PDF-Renderer seitenweise als Bild,
   Bilder zeigt die Seite direkt. Nichts landet in „Downloads“. */
var APP_ANSICHT=null;   /* {d, blob, name, pdf:bool, seiten, url} */
async function appDokAnsicht(d){
  var A=appP("AllHome");
  ansichtZu();
  APP_ANSICHT={d:d,laedt:true};
  ansichtZeichnen();
  try{
    var dl=await sb.storage.from(d._bucket||BUCKET).download(d.storage_path);
    if(dl.error)throw new Error(t("Datei konnte nicht geladen werden."));
    if(!APP_ANSICHT||APP_ANSICHT.d!==d)return;
    var blob=dl.data,pdf=istPdfDok(d)||blob.type==="application/pdf";
    APP_ANSICHT={d:d,blob:blob,name:dateiNameFuer(d,pdf),pdf:pdf,seiten:0,zoom:1};
    if(pdf){
      var r=await A.pdfOeffnen({daten:await blobBase64(blob)});
      if(!APP_ANSICHT||APP_ANSICHT.d!==d)return;
      APP_ANSICHT.seiten=(r&&r.seiten)||0;
    }else APP_ANSICHT.url=URL.createObjectURL(blob);
    ansichtZeichnen();
    if(pdf)ansichtSeitenLaden();
  }catch(e){
    if(APP_ANSICHT&&APP_ANSICHT.d===d){APP_ANSICHT.fehler=appFehler(e);ansichtZeichnen();}
  }
}
function dateiNameFuer(d,pdf){
  var n=String(d.filename||docTitel(d)||"dokument").replace(/[\\/:*?"<>|]+/g,"_");
  if(pdf&&!/\.pdf$/i.test(n))n+=".pdf";
  if(!pdf&&!/\.(jpe?g|png|webp|heic)$/i.test(n))n+=".jpg";
  return n;
}
function ansichtZeichnen(){
  var v=APP_ANSICHT,e=$("#appAnsicht");
  if(!v){if(e)e.remove();document.body.classList.remove("ansicht-open");return;}
  if(!e){e=document.createElement("div");e.id="appAnsicht";e.setAttribute("role","dialog");e.setAttribute("aria-modal","true");document.body.appendChild(e);}
  document.body.classList.add("ansicht-open");
  var kopf='<div class="aa-kopf"><button class="ibtn" data-a="ansicht-zu" aria-label="'+esc(t("Schließen"))+'">'+ic("x")+'</button>'+
    '<div class="aa-titel">'+esc(docTitel(v.d))+'</div>'+
    (v.blob?'<button class="ibtn" data-a="ansicht-laden" aria-label="'+esc(t("Herunterladen"))+'" title="'+esc(t("Herunterladen"))+'">'+ic("download")+'</button>'+
      '<button class="ibtn" data-a="ansicht-oeffnen" aria-label="'+esc(t("Öffnen mit"))+'" title="'+esc(t("Öffnen mit"))+'">'+ic("extern")+'</button>'+
      '<button class="ibtn" data-a="ansicht-teilen" aria-label="'+esc(t("Teilen"))+'" title="'+esc(t("Teilen"))+'">'+ic("share")+'</button>':"")+
    '</div>';
  var inhalt;
  if(v.fehler)inhalt='<div class="aa-leer">'+esc(v.fehler)+'</div>';
  else if(v.laedt)inhalt='<div class="aa-leer"><span class="spin"></span></div>';
  else if(v.pdf){
    var s="";for(var i=0;i<v.seiten;i++)s+='<div class="aa-seite" data-i="'+i+'"><span class="spin"></span></div>';
    inhalt='<div class="aa-seiten" id="aaSeiten">'+s+'</div>';
  }else inhalt='<div class="aa-seiten" id="aaSeiten"><img class="aa-bild" src="'+esc(v.url)+'" alt=""></div>';
  e.innerHTML=kopf+'<div class="aa-flaeche" id="aaFlaeche">'+inhalt+'</div>';
  zoomAn($("#aaFlaeche"));
}
/* Seiten nacheinander holen – 2× Bildschirmbreite, damit Zoomen scharf bleibt */
async function ansichtSeitenLaden(){
  var v=APP_ANSICHT,A=appP("AllHome");if(!v||!v.pdf)return;
  var breite=Math.min(2400,Math.round(Math.min(window.innerWidth,900)*(window.devicePixelRatio||1)*2));
  for(var i=0;i<v.seiten;i++){
    if(APP_ANSICHT!==v)return;
    try{
      var r=await A.pdfSeite({i:i,breite:breite});
      if(APP_ANSICHT!==v)return;
      var el=document.querySelector('.aa-seite[data-i="'+i+'"]');
      if(el){el.innerHTML='<img class="aa-bild" alt="'+esc(tf("Seite {0}",i+1))+'" src="data:image/jpeg;base64,'+r.daten+'">';
        el.style.aspectRatio=r.breite+" / "+r.hoehe;}
    }catch(e){var el2=document.querySelector('.aa-seite[data-i="'+i+'"]');if(el2)el2.textContent=appFehler(e);}
  }
}
function ansichtZu(){
  var v=APP_ANSICHT;if(!v)return;
  APP_ANSICHT=null;
  if(v.url)URL.revokeObjectURL(v.url);
  if(v.pdf){var A=appP("AllHome");if(A)A.pdfSchliessen().catch(function(){});}
  ansichtZeichnen();
}
/* Zwei Finger: Seitenbreite 100–400 %, die Fläche scrollt in beide Richtungen */
function zoomAn(f){
  if(!f)return;
  var start=null;
  function abstand(ev){var a=ev.touches[0],b=ev.touches[1];return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);}
  f.addEventListener("touchstart",function(ev){if(ev.touches.length===2&&APP_ANSICHT)start={d:abstand(ev),z:APP_ANSICHT.zoom||1};},{passive:true});
  f.addEventListener("touchmove",function(ev){
    if(!start||ev.touches.length!==2||!APP_ANSICHT)return;
    ev.preventDefault();
    var z=Math.max(1,Math.min(4,start.z*abstand(ev)/start.d)),s=$("#aaSeiten");
    APP_ANSICHT.zoom=z;if(s)s.style.width=(z*100)+"%";
  },{passive:false});
  f.addEventListener("touchend",function(ev){if(ev.touches.length<2)start=null;},{passive:true});
  f.addEventListener("dblclick",function(){if(!APP_ANSICHT)return;var s=$("#aaSeiten");APP_ANSICHT.zoom=(APP_ANSICHT.zoom||1)>1?1:2;if(s)s.style.width=(APP_ANSICHT.zoom*100)+"%";});
}

/* ================= Google-Dokumentenscanner =================
   Liefert fertig zugeschnittene Seiten; sie laufen danach durch denselben
   Ablauf wie Fotos aus dem eigenen Scanner (Abgleich, KI, Anfügen). */
function appScannerNutzen(){return istApp()&&!APP_SCAN_FEHLT&&SCAN&&!SCAN.eigeneKamera;}
async function appScannen(){
  if(!SCAN)return;
  var A=appP("AllHome"),platz=SCAN_MAX_SEITEN-SCAN.seiten.length;
  if(platz<=0&&!SCAN.ersetzen){toast(tf("Höchstens {0} Seiten je Dokument.",SCAN_MAX_SEITEN),true);scanModus("seiten");return;}
  arbeitZeigen(t("Scanner wird geöffnet …"));
  try{
    var r=await A.scannen({seiten:SCAN.ersetzen?1:Math.min(platz,40)});
    if(!SCAN)return;
    var n=(r&&r.seiten)||0;
    if(!n){SCAN.ersetzen=null;if(SCAN.seiten.length)scanModus("seiten");else scanZurueck();return;}
    var bloecke=[];
    for(var i=0;i<n;i++){
      arbeitZeigen(n>1?tf("Seite {0} von {1} wird übernommen …",i+1,n):t("Seite wird übernommen …"));
      var s=await A.scanSeite({i:i});
      bloecke.push(base64Blob(s.daten,"image/jpeg"));
    }
    A.scanFertig().catch(function(){});
    await fertigeSeitenDazu(bloecke);
  }catch(e){
    if(!SCAN)return;
    if(e&&e.code==="NICHT_VERFUEGBAR"){APP_SCAN_FEHLT=true;toast(t("Google-Scanner nicht verfügbar – es geht mit dem eigenen weiter."),true);scanModus("kamera");return;}
    toast(appFehler(e),true);
    if(SCAN.seiten.length)scanModus("seiten");else scanZurueck();
  }
}
async function fertigeSeitenDazu(bloecke){
  if(!SCAN)return;
  var fehler=0;
  for(var i=0;i<bloecke.length;i++){
    if(!SCAN)return;
    if(SCAN.seiten.length>=SCAN_MAX_SEITEN&&!SCAN.ersetzen)break;
    try{var img=await bildLaden(bloecke[i]);await seiteAusBild(img,img.naturalWidth,img.naturalHeight,null,true);}
    catch(e){fehler++;}
  }
  if(!SCAN)return;
  if(fehler)toast(tn(fehler,"{0} Seite ließ sich nicht übernehmen.","{0} Seiten ließen sich nicht übernehmen."),true);
  entwurfMerken();
  if(SCAN.seiten.length){if(SCAN.ersetzt)SCAN.ersetzt=false;else SCAN.akt=SCAN.seiten.length-1;scanModus("seiten");}
  else scanZurueck();
}

/* ================= Erinnerungen =================
   Lokal geplant, kein Server: bei jedem Öffnen für alle Haushalte neu.
   Dieselben Regeln und Schalter wie „Zu erledigen“: Erledigtes und Weggeklicktes erinnert nicht, Später erst danach. */
function erinnerungenAn(){try{return localStorage.getItem(APP_ERINNERN_KEY)==="1";}catch(e){return false;}}
async function erinnerungenSchalten(an,still){
  var LN=appP("LocalNotifications");if(!LN)return;
  if(an){
    try{
      var p=await LN.checkPermissions();
      if(p.display!=="granted")p=await LN.requestPermissions();
      if(p.display!=="granted"){toast(t("Benachrichtigungen sind für All-Home ausgeschaltet (Android-Einstellungen)."),true);an=false;}
    }catch(e){an=false;}
  }
  try{localStorage.setItem(APP_ERINNERN_KEY,an?"1":"0");}catch(e){}
  if(an)await erinnerungenPlanen();
  else await erinnerungenLoeschen(LN);
  if(!still)toast(an?t("Erinnerungen an"):t("Erinnerungen aus"));
}
/* Daten eines anderen Haushalts – gleiche Abfragen wie ladeDaten/ladeSetup */
async function haushaltDaten(id){
  var a=await Promise.all([
    function(){return ohnePapierkorb(sb.from("contracts").select("*").eq("household_id",id));},
    function(){return ohnePapierkorb(sb.from("documents").select(DOK_SPALTEN).eq("household_id",id)).eq("doc_type","preisaenderung");},
    function(){return sb.from("persons").select("*").eq("household_id",id);},
    function(){return sb.from("nk_abrechnungen").select("*").eq("household_id",id).order("von",{ascending:true});},
    function(){return sb.from("household_setup").select("*").eq("household_id",id).maybeSingle();},
    function(){return sb.from("erledigt").select("schluessel").eq("household_id",id).limit(1000);}
  ].map(mitWiederholung).concat([atAbfragen(id)]));
  /* auch Erledigtes und AllTrack: lieber den bisherigen Plan dieses Hauses behalten als mit halben Daten neu planen (1.37.0) */
  for(var i=0;i<6;i++)if(a[i].error)throw a[i].error;
  var at=a[6];if(at.fehler)throw at.fehler;
  return {energie:energieAuswerten(at.tarife,at.aenderungen,todayISO()),atDoks:at.doks||[],contracts:a[0].data||[],docs:a[1].data||[],persons:a[2].data||[],nk:a[3].data||[],setup:a[4].data||{household_id:id,arten:[],eingerichtet:true},
    erledigt:a[5].data||[]};
}
/* Rechnet mit den Daten eines anderen Haushalts, ohne die Anzeige anzufassen (alles synchron) */
function mitHaushalt(h,daten,fn){
  if(!daten)return fn(h);
  var alt=[HH,CONTRACTS,DOCS,PERSONS,NK,SETUP,ERLEDIGT,ENERGIE,AT_DOKS];
  HH=h;CONTRACTS=daten.contracts;DOCS=daten.docs;PERSONS=daten.persons;NK=daten.nk;SETUP=daten.setup;ERLEDIGT=daten.erledigt||[];
  ENERGIE=daten.energie||{};AT_DOKS=daten.atDoks||[];
  try{return fn(h);}
  finally{HH=alt[0];CONTRACTS=alt[1];DOCS=alt[2];PERSONS=alt[3];NK=alt[4];SETUP=alt[5];ERLEDIGT=alt[6];ENERGIE=alt[7];AT_DOKS=alt[8];}
}
/* Name in der Benachrichtigung: Kennzeichen vor dem Versicherer, bei Ausweisen der Inhaber */
function erinnerungName(c){var a=artInfo(c.art||"sonstiges"),d=c.details||{},n=terminTitel(c,a);
  if(a.kein_anbieter&&d.inhaber&&n.indexOf(d.inhaber)<0)n+=" · "+d.inhaber;
  return n+(artFehltImNamen(c,a)?" ("+a.label+")":"");}
function tageZwischen(a,b){return Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);}
function plusTage(iso,n){var d=new Date(iso+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
/* Fristen eines Haushalts: {key, datum, art, name, text, href} */
function fristenDesHaushalts(h){
  var aus=[],heute=todayISO();
  if(smartAn("fristen"))CONTRACTS.forEach(function(c){
    if(c.status!=="aktiv")return;
    var f=fristInfo(c);
    if(f.kind!=="fest"||!f.lastDay||f.lastDay<heute)return;
    aus.push({key:"frist:"+c.id+":"+f.lastDay,datum:f.lastDay,art:"frist",name:erinnerungName(c),href:"#/vertrag?id="+c.id});
  });
  /* AllTrack (1.36.0): letzter Kündigungstag, Tarifende und Preiserhöhung von Strom, Gas, Wasser – Schlüssel wie unter
     „Zu erledigen“, damit Erledigt und Später auch hier gelten. Ist die Kündigung erledigt, bleibt auch das Tarifende still. */
  var at=atBereiche(),atPreis={};
  function atName(b,anbieter){return artInfo(b.k).label+(anbieter?" · "+anbieter:"");}
  if(smartAn("fristen"))at.forEach(function(b){
    var l=atLaufzeit(b.sp);if(!l)return;
    var ks="atfrist:"+b.sp+":"+l.frist,href="#/art?k="+b.k;
    if(l.frist>=heute)aus.push({key:ks,datum:l.frist,art:"frist",name:atName(b,l.anbieter),angenommen:l.angenommen,href:href});
    if(l.ende>=heute&&l.ende!==l.frist&&!istWeg(ks)&&!istErledigt(ks))
      aus.push({key:"atende:"+b.sp+":"+l.ende,datum:l.ende,art:"ende",name:atName(b,l.anbieter),href:href});
  });
  if(smartAn("preis"))at.forEach(function(b){
    var x=atKommend(b.sp);if(!x||!x.erhoehung||!istIsoDatum(x.frist)||x.frist<heute)return;
    atPreis[b.sp]=1;
    aus.push({key:"at:"+b.sp+":"+x.ab,datum:x.frist,art:"preis",name:atName(b,x.anbieter),ab:x.ab,href:"#/art?k="+b.k});
  });
  /* Preiserhöhung laut Schreiben: bis wann, sagt preisFrist je Vertragsart */
  if(smartAn("preis"))preisBriefe().forEach(function(x){
    if(x.sp&&atPreis[x.sp])return;   /* dasselbe Ereignis steht schon aus AllTrack da */
    aus.push({key:"preis:"+x.d.id,datum:x.bis,art:"preis",name:(x.c&&x.c.anbieter)||t("Preiserhöhung"),vom:x.vom,ab:x.ab,href:x.c?"#/vertrag?id="+x.c.id:"#/dokumente"});
  });
  if(smartAn("termine"))CONTRACTS.forEach(function(c){
    var a=artInfo(c.art||"sonstiges");
    var td=imArchiv(c)?null:terminDatum(c,a);if(!istIsoDatum(td))return;
    var dt=String(td).slice(0,10);if(dt<heute)return;
    var x={key:"termin:"+c.id+":"+td,datum:dt,art:"termin",name:erinnerungName(c),was:terminWas(c,a),href:"#/vertrag?id="+c.id};
    if(AUSWEIS_ARTEN[a.key]){
      x.tage=[AUSWEIS_TAGE,7,0];
      aus.push(Object.assign({},x,{key:"termin6:"+c.id+":"+td,tage:[-tageZwischen(dt,addMonthsISO(dt,-6))],wann:t("in 6 Monaten")}));
    }
    aus.push(x);
  });
  if(smartAn("nebenkosten")){
    var neu=nkNeueste();
    if(neu){var e=nkFristEinwand(neu);
      if(e&&e>=heute&&nkAuffaellig(neu).length)aus.push({key:"nkeinwand:"+neu.id,datum:e,art:"nk",name:tf("Nebenkosten {0}",nkLabel(neu)),href:"#/nebenkosten?id="+neu.id});}
  }
  return aus.filter(function(x){return !istWeg(x.key)&&!erinnerungErledigt(x.key);}).map(function(x){x.hh=h.id;x.haus=h.name||"";x.bis=spaeterBis(x.key);return x;});
}
function erinnerungText(f,vorher){
  var wann=f.wann||(vorher===0?t("heute"):tn(vorher,"in {0} Tag","in {0} Tagen"));
  if(f.art==="frist")return {titel:vorher===0?tf("{0}: heute letzter Kündigungstag",f.name):tf("{0}: Kündigungsfrist {1}",f.name,wann),
    text:tf("Letzter Kündigungstag: {0}",fmtDate(f.datum))+atAngenommen(f)};
  if(f.art==="termin")return {titel:f.name+": "+f.was+" "+wann,text:fmtDate(f.datum)};
  if(f.art==="preis")return {titel:tf("{0}: Sonderkündigung prüfen",f.name),
    text:f.ab?tf("Preiserhöhung ab {0} · Sonderkündigung bis {1}",fmtDate(f.ab),fmtDate(f.datum)):tf("Schreiben vom {0}",fmtDate(f.vom))+" · "+tf("Sonderkündigung bis {0}",fmtDate(f.datum))};
  if(f.art==="ende")return {titel:f.name,text:tf("Tarif endet am {0} · Zeit für einen Vergleich",fmtDate(f.datum))};
  return {titel:tf("{0}: Einwände bis {1}",f.name,fmtDate(f.datum)),text:t("Danach gilt die Abrechnung als anerkannt.")};
}
/* Feste Nummern je Haus (Platz für 100): Ist eines gerade nicht erreichbar, bleiben genau seine Erinnerungen stehen (1.37.0) */
function erinnerungNummern(haeuser){
  var aus={},belegt={};
  haeuser.map(function(h){return String(h.id);}).sort().forEach(function(id){
    var n=0;for(var i=0;i<id.length;i++)n=(n*31+id.charCodeAt(i))%20000;
    while(belegt[n])n=(n+1)%20000;
    belegt[n]=1;aus[id]=100000+n*100;
  });
  return aus;
}
async function erinnerungenPlanen(){
  if(!istApp()||!erinnerungenAn()||!me||!HH)return;
  var LN=appP("LocalNotifications");if(!LN)return;
  APP_PLAN_AM=Date.now();energieHeute();
  try{var p=await LN.checkPermissions();if(p.display!=="granted")return;}catch(e){return;}
  if(teileFehlen().length)return;   /* unvollständig geladen: den bisherigen Plan stehen lassen (1.36.0) */
  var fristen=[],nummern=erinnerungNummern(HOUSEHOLDS),bleibt=[],zaehler={};
  for(var i=0;i<HOUSEHOLDS.length;i++){
    var h=HOUSEHOLDS[i];
    try{
      var daten=h.id===HH.id?null:await haushaltDaten(h.id);
      fristen=fristen.concat(mitHaushalt(h,daten,fristenDesHaushalts));
    }catch(e){bleibt.push(nummern[h.id]);}   /* nicht erreichbar: sein bisheriger Plan bleibt, die anderen werden neu geplant */
  }
  var jetzt=Date.now(),liste=[],mehrHaeuser=HOUSEHOLDS.length>1;
  fristen.forEach(function(f){
    (f.tage||(f.art==="preis"?[7,0]:(f.art==="ende"?[30]:[30,7,0]))).forEach(function(v){
      var p=f.datum.split("-"),at=new Date(+p[0],+p[1]-1,+p[2]-v,9,0,0);
      if(at.getTime()<=jetzt)return;
      if(f.bis){var sp=f.bis.split("-");if(at<new Date(+sp[0],+sp[1]-1,+sp[2],0,0,0))return;}   /* Später: vorher nicht erinnern */
      var tx=erinnerungText(f,v);
      liste.push({at:at,titel:tx.titel,text:tx.text+(mehrHaeuser&&f.haus?" · "+f.haus:""),hh:f.hh,href:f.href});
    });
  });
  liste.sort(function(a,b){return a.at-b.at;});
  liste=liste.slice(0,60);
  try{
    await LN.createChannel({id:"fristen",name:t("Fristen und Termine"),importance:4,visibility:0});
    var offen=await LN.getPending();
    var weg=((offen&&offen.notifications)||[]).filter(function(n){return !bleibt.some(function(b){return n.id>=b&&n.id<b+100;});});
    if(weg.length)await LN.cancel({notifications:weg.map(function(n){return {id:n.id};})});
    if(liste.length)await LN.schedule({notifications:liste.map(function(x){
      var nr=zaehler[x.hh]=(zaehler[x.hh]||0)+1;
      return {id:nummern[x.hh]+nr-1,title:x.titel,body:x.text,channelId:"fristen",smallIcon:"ic_stat_allhome",
        schedule:{at:x.at,allowWhileIdle:true},isExactNotification:false,extra:{hh:x.hh,href:x.href}};
    })});
  }catch(e){}
}

async function erinnerungenLoeschen(LN){
  try{var o=await LN.getPending();if(o&&o.notifications&&o.notifications.length)await LN.cancel({notifications:o.notifications.map(function(n){return {id:n.id};})});}catch(e){}
}
async function appAbmelden(){
  if(!istApp())return;
  APP_EINRICHTEN_GEZEIGT=false;APP_GETEILT=null;
  var LN=appP("LocalNotifications");if(!LN)return;
  await erinnerungenLoeschen(LN);
}

/* ================= Anmeldeseite: Versionszeile ================= */
function appVersionZeile(){
  return istApp()&&APP&&APP.version?'<p class="mut appv">'+esc("All-Home-App "+APP.version)+'</p>':"";
}

/* ================= Bedienung =================
   Eine delegierte Behandlung für die ganze App: jeder Knopf trägt data-a. */
/* Knopf mit Hintergrund-Arbeit: sofort gedimmt mit Kreisel, weitere Klicks zählen nicht, bis sie fertig ist */
function laeuft(el,p){
  if(!el||!el.setAttribute||!p||typeof p.then!=="function")return;
  var knoepfe=el.tagName==="FORM"?Array.prototype.slice.call(el.querySelectorAll('button[type="submit"]')):[el];
  el.setAttribute("aria-busy","true");
  knoepfe.forEach(function(k){k.classList.add("laeuft");});
  var fertig=function(){el.removeAttribute("aria-busy");knoepfe.forEach(function(k){k.classList.remove("laeuft");});};
  p.then(fertig,fertig);
}
document.addEventListener("click",function(ev){
  var b=ev.target.closest("[data-a]");
  if(!b)return;
  if(b.getAttribute&&b.getAttribute("aria-busy")==="true")return;
  var a=b.dataset.a,id=b.dataset.id;
  /* Suche (1.31.0): wer einen Treffer öffnet, findet das Suchwort später unter „Zuletzt gesucht“ */
  if(b.closest("#sErg")&&a!=="such-wieder"&&a!=="such-verlauf-weg")sucheMerken();

  /* --- Rahmen --- */
  if(a==="theme-set"){closeModal(true);themeSetzen(b.dataset.d);render();return;}
  if(a==="lang"){closeModal(true);laeuft(b,setzeSprache(b.dataset.l));return;}
  if(a==="modal-close"){closeModal();return;}
  /* ＋ in Leiste und Seitenleiste: Blatt statt Seite (1.29.0); #/neu bleibt für neue Tabs und Verweise */
  if(a==="neu-blatt"){ev.preventDefault();neuBlatt();return;}
  if(a==="rf-ja"){rueckfrageZu(true);return;}
  if(a==="rf-nein"){rueckfrageZu(false);return;}
  if(a==="toast-aktion"){var ta=TOAST_AKTION;toastWeg();if(ta)ta.fn();return;}
  if(a==="logout"){laeuft(b,doLogout());return;}
  if(a==="geraet-weg"){laeuft(b,geraetAbmelden(id));return;}
  if(a==="pk-menue"){papierkorbMenue(id);return;}
  if(a==="pk-zurueck"){closeModal(true);laeuft(b,papierkorbZurueck(pkTabelle(id),[id.slice(2)]));return;}
  if(a==="pk-weg"){laeuft(b,papierkorbLeeren(id));return;}
  if(a==="pk-leeren"){laeuft(b,papierkorbLeeren());return;}
  if(a==="geraete-andere-weg"){laeuft(b,andereGeraeteAbmelden());return;}
  if(a==="suche"){go("#/suche");return;}
  if(a==="noop"){return;}
  /* 1.31.0: Sprungleiste, Formularseite, Erststart, Suchseite */
  if(a==="sprung"){sprungZu(b.dataset.z);return;}
  if(a==="form-abbrechen"){formularVerlassen(null);return;}
  if(a==="erst-wahl"){erstWahl(b.dataset.k,b.dataset.v);return;}
  if(a==="erst-selbst"){ERSTSTART.liste=true;if(erstFertig())setupWahl=erstArten();render();window.scrollTo(0,0);return;}
  if(a==="such-zurueck"){if(WEG_STAPEL.length)history.back();else go("#/start");return;}
  if(a==="such-wieder"){var swf=$("#sq");if(swf){swf.value=b.dataset.q||"";sucheEingabe();}return;}
  if(a==="such-verlauf-weg"){try{localStorage.removeItem(suchVerlaufKey());}catch(e){}sucheLaufen();var swq=$("#sq");if(swq)try{swq.focus({preventScroll:true});}catch(e){}return;}
  if(a==="such-person"){medFilter.person=id||"";go("#/gesundheit");return;}
  if(a==="such-treffer"){return;}
  if(a==="neu-laden"){LADEFEHLER=null;SETUP_FEHLER=null;starteSitzung();return;}
  if(a==="teile-neu"){laeuft(b,teileNeuLaden(false));return;}

  /* --- Anmeldung --- */
  if(a==="signup"){AUTH_MODE="signup";var sm=$("#a_mail"),smw=sm?sm.value:"";render();var sm2=$("#a_mail");if(sm2)sm2.value=smw;var vn=$("#a_vorname");if(vn)vn.focus();return;}
  if(a==="auth-login"){AUTH_MODE="login";AUTH_HINWEIS="";render();return;}
  if(a==="reset-abbruch"){laeuft(b,resetAbbrechen());return;}
  if(a==="freigabe-pruefen"){laeuft(b,freigabePruefen());return;}
  if(a==="fg-ja"){laeuft(b,freigabeEntscheiden("freigeben"));return;}
  if(a==="fg-nein"){laeuft(b,freigabeEntscheiden("ablehnen"));return;}
  if(a==="reg-ja"){laeuft(b,regFreigeben(id));return;}
  if(a==="reg-nein"){laeuft(b,regAblehnen(id));return;}
  if(a==="reg-pw"){laeuft(b,regPasswort(b.dataset.mail));return;}
  if(a==="nka-start"){laeuft(b,nkaStartBlatt());return;}
  if(a==="nka-los"){nkaLos(b.dataset.k==="schnell"?"schnell":"gruendlich");return;}
  if(a==="nka-del"){laeuft(b,nkaLoeschen("nk_berichte",id,t("Diesen Bericht samt Rückfragen löschen?")));return;}
  if(a==="nka-fdel"){laeuft(b,nkaLoeschen("nk_fragen",id,t("Diese Rückfrage löschen?")));return;}
  if(a==="nka-gdel"){laeuft(b,nkaLoeschen("nk_gedaechtnis",id,t("Diesen Eintrag aus dem Gedächtnis löschen?")));return;}
  if(a==="nka-uebersetzen"){laeuft(b,nkaUebersetzen(id));return;}
  if(a==="zt-tab"){ZT_ANSICHT.tab=b.dataset.k||"uebersicht";if(route().params.tab)location.replace("#/zentrale");else render();return;}
  if(a==="zt-zr"){ZT_ANSICHT.zr=b.dataset.k||"monat";var ztY=window.scrollY;render();window.scrollTo(0,ztY);return;}
  if(a==="zt-ef"){ZT_ANSICHT.ef=b.dataset.k||"alle";render();return;}
  if(a==="zt-plus"){laeuft(b,ztPlus());return;}
  if(a==="zt-konto"){ztKontoBlatt(id);return;}
  if(a==="zt-sperren"){laeuft(b,ztSperren(id,b.dataset.k==="an"));return;}
  if(a==="zt-logo"){laeuft(b,ztLogoRolle(id,b.dataset.k==="an"));return;}
  if(a==="forgot"){laeuft(b,doForgot());return;}
  if(a==="code-neu"){laeuft(b,codeNeuSenden());return;}
  /* --- Android-App --- */
  if(a==="app-e-sperre"||a==="app-e-erinnern"){if(!b.disabled)b.classList.toggle("on");return;}
  if(a==="app-einrichten-ok"){laeuft(b,appEinrichtenFertig());return;}
  if(a==="app-sperre"){laeuft(b,appSperreUmschalten());return;}
  if(a==="app-schutz"){laeuft(b,appSchutzUmschalten());return;}
  if(a==="app-erinnern"){laeuft(b,erinnerungenSchalten(!erinnerungenAn()).then(render));return;}
  if(a==="app-update"){laeuft(b,appAktualisieren());return;}
  if(a==="app-link-teilen"){laeuft(b,teilenMoeglich()?teilen(appLinkText()):kopieren(APP_LINK));return;}
  /* Im Browser bleibt es ein normaler Link; in der App startet er die AllTrack-App, falls installiert */
  if(a==="alltrack-oeffnen"){if(istApp()){ev.preventDefault();allTrackOeffnen(b.getAttribute("href"));}return;}
  if(a==="geteilt-ja"){laeuft(b,geteiltHochladen());return;}
  if(a==="geteilt-nein"){laeuft(b,geteiltVerwerfen());return;}
  if(a==="ansicht-zu"){ansichtZu();return;}
  if(a==="ansicht-laden"){if(APP_ANSICHT&&APP_ANSICHT.blob)laeuft(b,appSpeichern(APP_ANSICHT.blob,APP_ANSICHT.name));return;}
  if(a==="ansicht-oeffnen"||a==="ansicht-teilen"){if(APP_ANSICHT&&APP_ANSICHT.blob)laeuft(b,appWeitergeben(APP_ANSICHT.blob,APP_ANSICHT.name,a==="ansicht-oeffnen"?"oeffnen":"teilen"));return;}

  /* --- Haushalt --- */
  if(a==="hh-switch"){laeuft(b,haushaltWaehlen());return;}
  if(a==="hh-pick"){laeuft(b,haushaltSetzen(b.dataset.id));return;}
  if(a==="ki-set"){laeuft(b,setzeKiStufe(b.dataset.v));return;}
  if(a==="ki-blatt"){laeuft(b,kiStufeBlatt());return;}
  if(a==="ki-einmal"){neuWegeNeu(b,null,b.getAttribute("aria-expanded")!=="true");return;}
  if(a==="ki-einmal-set"){neuWegeNeu(b,b.dataset.v,false);return;}
  if(a==="sprache-blatt"){spracheBlatt();return;}
  if(a==="darst-blatt"){darstellungBlatt();return;}
  if(a==="dh-an"){dhSchalten(!dhAn());return;}
  if(a==="dh-neu"){dhSchalten(true);return;}
  if(a==="dh-extras"){dhMerk("ah_haus_extras",dhMerk("ah_haus_extras")==="0"?null:"0");render();darstellungBlatt();return;}
  if(a==="alltrack-blatt"){laeuft(b,alltrackBlatt());return;}
  if(a==="alltrack-set"){laeuft(b,setzeAlltrack(b.dataset.v));return;}
  if(a==="logo-neu"){laeuft(b,logoFormular(null,b.dataset.name||""));return;}
  if(a==="logo-edit"){laeuft(b,logoFormular(id));return;}
  if(a==="logo-holen"){laeuft(b,logoHolen());return;}
  if(a==="logo-datei"){var lf=$("#l_file");if(lf)lf.click();return;}
  if(a==="logo-del"){laeuft(b,logoLoeschen(id));return;}
  if(a==="hh-neu"){laeuft(b,hausFormular(null));return;}
  if(a==="hh-edit"){laeuft(b,hausFormular(id));return;}
  if(a==="hh-join"){laeuft(b,beitretenFormular());return;}
  if(a==="hh-invite"){laeuft(b,einladen(id));return;}
  if(a==="hh-copy"){laeuft(b,kopieren(b.dataset.text));return;}
  if(a==="hh-share"){laeuft(b,teilen(b.dataset.text));return;}
  if(a==="hh-leave"){laeuft(b,hausVerlassen(id));return;}
  if(a==="hh-del"){laeuft(b,loeschenFormular(id));return;}
  if(a==="mg-menu"){laeuft(b,mitgliedMenue(id,b.dataset.uid));return;}
  if(a==="mg-admin"){laeuft(b,mitgliedAdmin(id,b.dataset.uid,b.dataset.v==="1"));return;}
  if(a==="mg-remove"){laeuft(b,mitgliedEntfernen(id,b.dataset.uid));return;}

  /* --- Einrichtung --- */
  if(a==="art-toggle"){
    var k=b.dataset.k;
    if(!setupWahl)setupWahl=aktiveArten().slice();
    var i=setupWahl.indexOf(k);
    if(i>=0)setupWahl.splice(i,1);else setupWahl.push(k);
    render();return;
  }
  if(a==="setup-save"){laeuft(b,setupSpeichern());return;}

  /* --- Verträge --- */
  if(a==="v-neu"){laeuft(b,oeffneForm(b.dataset.k,null,null));return;}
  if(a==="v-edit"){var c=vertragById(id);if(c)oeffneForm(c.art||"sonstiges",id,null);return;}
  if(a==="v-laufzeit"){var cl=vertragById(id);if(cl)oeffneForm(cl.art||"sonstiges",id,null,"laufzeit");return;}
  if(a==="v-del"){laeuft(b,loescheVertrag(id));return;}
  if(a==="v-kuendigen"){laeuft(b,kuendigenBlatt(id));return;}
  if(a==="v-abloesen"){laeuft(b,vertragAbloesen(id,b.dataset.k));return;}
  if(a==="v-kuend-ok"){var zum=val("k_zum");closeModal(true);setzeStatus(id,"gekuendigt",zum);return;}
  if(a==="v-aktiv"){closeModal(true);laeuft(b,setzeStatus(id,"aktiv"));return;}
  if(a==="v-menue"){vertragMenue(id);return;}
  if(a==="dok-hinzu"){dokHinzuBlatt(b.dataset.vertrag);return;}
  if(a==="ics"){laeuft(b,icsExport(id));return;}

  /* --- Scannen und Hochladen --- */
  if(a==="scan"){closeModal(true);scanStart({vertrag:b.dataset.vertrag||null,art:b.dataset.art||null,med:b.dataset.med||null,person:b.dataset.person||null,doc:b.dataset.doc||null,nk:b.dataset.nk||null,stufe:b.dataset.stufe||null});return;}
  if(a==="datei-waehlen"){closeModal(true);dateiWaehlen({vertrag:b.dataset.vertrag||null,art:b.dataset.art||null,stufe:b.dataset.stufe||null});return;}
  if(a==="leer-auf"){var lk=b.dataset.k;LEER_AUF[lk]=!LEER_AUF[lk];render();var lb=document.querySelector('[data-a="leer-auf"][data-k="'+lk+'"]');if(lb)lb.focus({preventScroll:true});return;}
  if(a==="imp-mehr"){IMPORT.ergebnisse=[];REVIEW=null;render();return;}
  if(a==="imp-fertig"){IMPORT.ergebnisse=[];REVIEW=null;go("#/vertraege");return;}
  if(a==="zv-link"){laeuft(b,vorschlagZuordnen(id,b.dataset.cid));return;}
  if(a==="zv-neu"){dokumentNeuerEintrag(id,b.dataset.k);return;}

  /* --- Bestätigung nach dem Einlesen --- */
  if(a==="rv-link"){laeuft(b,reviewZuordnen(id));return;}
  if(a==="rv-person"){laeuft(b,reviewPersonSetzen(id));return;}
  if(a==="rv-rueckseite"){laeuft(b,rueckseiteAnhaengen(id,b.dataset.k,false));return;}
  if(a==="d-rueckseite"){laeuft(b,rueckseiteAnhaengen(id,b.dataset.k,true));return;}
  if(a==="v-person"){laeuft(b,vertragPersonSetzen(id));return;}
  if(a==="rv-neu"){laeuft(b,reviewNeuerVertrag(b.dataset.k));return;}
  if(a==="rv-archiv"){REVIEW=null;go("#/vertraege");return;}
  if(a==="rv-anders"){if(REVIEW)dokumentZuordnen(REVIEW.id);return;}
  if(a==="rv-trotzdem"){REVIEW_TROTZDEM=true;REVIEW_WAHL=null;render();return;}
  if(a==="ab-zeile"){if(REVIEW_WAHL){var kz=b.dataset.k;REVIEW_WAHL[kz]=!REVIEW_WAHL[kz];render();}return;}
  if(a==="rv-uebernehmen"){laeuft(b,abgleichUebernehmen());return;}
  if(a==="rv-fertig"){laeuft(b,abgleichFertig());return;}
  if(a==="rv-med-ok"){var md=REVIEW;REVIEW=null;go(ablageZiel(md,"#/gesundheit"));return;}

  /* --- Dokumente --- */
  if(a==="d-open"){laeuft(b,dokumentOeffnen(id));return;}
  if(a==="d-view"){laeuft(b,dokumentAnzeigen(id));return;}
  if(a==="d-laden"){laeuft(b,dokumentHerunterladen(id));return;}
  if(a==="d-teilen"){laeuft(b,dokumentTeilen(id));return;}
  if(a==="at-doc"){laeuft(b,atDokAnzeigen(id));return;}
  if(a==="d-del"){laeuft(b,dokumentLoeschen(id));return;}
  if(a==="d-del-wahl"){laeuft(b,dokumenteAuswahlLoeschen());return;}
  if(a==="ab-wahl"){laeuft(b,ablageWahl(id));return;}
  if(a==="ab-alle"){laeuft(b,ablageAlle());return;}
  if(a==="d-link"){laeuft(b,dokumentZuordnen(id));return;}
  if(a==="d-link-neu"){dokumentNeuerEintrag(id,b.dataset.k);return;}
  if(a==="d-link-pick"){laeuft(b,dokumentVerknuepfen(id,b.dataset.cid));return;}
  if(a==="d-reanalyze"){laeuft(b,analyseNachholen(id));return;}
  if(a==="d-neu-lesen"){neuLesenBlatt(id,b);return;}
  if(a==="d-relesen"){laeuft(b,analyseNachholen(id,b.dataset.v,b));return;}
  if(a==="d-alle-nachholen"){laeuft(b,analyseAlleNachholen());return;}
  if(a==="vt-alle"){suchtextEinreihen(suchtextOffen().map(function(d){return d.id;}),true);return;}
  if(a==="vt-halt"){ST.halt=true;suchtextKarteZeigen();return;}
  if(a==="pv-weg"){laeuft(b,preisWeg(id,b.dataset.bis));return;}
  if(a==="mappe-blatt"){mappeBlatt();return;}
  if(a==="mappe-opt"){mappeWahl(b);return;}
  if(a==="mappe-pdf"){laeuft(b,mappeErstellen(false));return;}
  if(a==="mappe-teilen"){laeuft(b,mappeErstellen(true));return;}
  if(a==="d-seiten"){laeuft(b,seitenHinzufuegen(id));return;}
  if(a==="d-pdf-an"){var pa=$("#pdfAn");if(pa)pa.click();return;}
  if(a==="bb"){laeuft(b,bbBlaettern(Number(b.dataset.r)||0));return;}
  if(a==="bb-tab"){if(BB&&BB.urls[BB.i]){if(istApp())laeuft(b,appBildWeitergeben(BB.urls[BB.i],tf("Seite {0}",BB.i+1)+".jpg"));else window.open(BB.urls[BB.i],"_blank","noopener");}return;}

  /* --- Gesundheit --- */
  if(a==="med-open"){go("#/gesundheit?doc="+id);return;}
  if(a==="med-filter"){medFilter.offen=!medFilter.offen;render();return;}
  if(a==="med-ansicht"){medFilter.ansicht=b.dataset.k||"zeit";render();return;}
  if(a==="med-nachholen"){laeuft(b,medNachholen(id?[id]:null));return;}
  if(a==="med-edit"){laeuft(b,medFormular(id));return;}
  if(a==="med-menue"){medMenue(id);return;}
  if(a==="med-tovertrag"){laeuft(b,medZuVertrag(id));return;}
  if(a==="med-csv"){laeuft(b,medCsv());return;}
  if(a==="med-person-neu"){
    if(b.disabled)return;
    b.disabled=true;b.textContent=t("Wird angelegt …");   /* sofort sichtbar, ein zweiter Klick zählt nicht */
    personAnlegen(b.dataset.name,id).then(function(){render();});return;
  }
  if(a==="pers-verw"){laeuft(b,personenVerwalten());return;}
  if(a==="pers-del"){laeuft(b,personLoeschen(id));return;}

  /* --- Intelligente Funktionen --- */
  if(a==="weg"){laeuft(b,wegklicken(b.dataset.key));return;}
  if(a==="nkh-auf"){NKH_AUF[b.dataset.k]=!NKH_AUF[b.dataset.k];render();return;}
  if(a==="nkh-ein"){laeuft(b,einblenden(function(k){return k.indexOf("nkh:"+id+":")===0;}));return;}
  if(a==="smart"){laeuft(b,smartSchalten(b.dataset.k,b.dataset.v==="1"));return;}
  /* --- Zu erledigen (1.26.0) --- */
  if(a==="aufg"){aufgBlatt(b.dataset.k);return;}
  if(a==="erl-ok"){laeuft(b,erledigtSetzen(b.dataset.k));return;}
  if(a==="sp-ok"){laeuft(b,spaeterSetzen(b.dataset.k,b.dataset.d));return;}
  if(a==="sp-weg"){laeuft(b,spaeterSetzen(b.dataset.k,null));return;}
  if(a==="erl-weg"){laeuft(b,erledigtZurueck(b.dataset.k));return;}
  if(a==="nicht-noetig"){laeuft(b,nichtNoetig(b.dataset.k));return;}
  if(a==="luecken-auf"){LUECKEN_AUF=!LUECKEN_AUF;render();var lz=document.querySelector('[data-a="luecken-auf"]');if(lz)lz.focus({preventScroll:true});return;}

  /* --- Nebenkosten --- */
  if(a==="nk-neu"){laeuft(b,nkFormular(null,null,[]));return;}
  if(a==="nk-edit"){laeuft(b,nkFormular(id,null,[]));return;}
  if(a==="nk-del"){laeuft(b,nkLoeschen(id));return;}
  if(a==="nk-erledigt"){laeuft(b,nkErledigt(id));return;}
  if(a==="nk-fern"){laeuft(b,nkFernSetzen(id,b.dataset.v==="ja"));return;}
  if(a==="nk-vz"){laeuft(b,nkVzUebernehmen(id));return;}
  if(a==="nk-csv"){laeuft(b,nkCsv());return;}
  if(a==="nk-pos-neu"){laeuft(b,nkPosNeu());return;}
  if(a==="nk-pos-weg"){laeuft(b,nkPosWeg(Number(b.dataset.i)));return;}
  if(a==="nk-datei"){NK_DATEI_ZIEL=id||null;var nd=$("#nkDatei");if(nd)nd.click();return;}
  if(a==="nk-lesen"){laeuft(b,nkAuslesen([],id,null));return;}
  if(a==="uz-wahl"){umzugWahl(b.dataset.k,id);return;}
  if(a==="uz-ansicht"){UMZUG.ansicht=b.dataset.k||"vertraege";UMZUG.q="";render();return;}
  if(a==="uz-alle"){umzugAlle();return;}
  if(a==="uz-leeren"){UMZUG.wahl={v:{},d:{},n:{}};umzugNeuZeichnen();return;}
  if(a==="uz-pruefen"){laeuft(b,umzugPruefen());return;}
  if(a==="uz-los"){laeuft(b,umzugLos());return;}
  if(a==="uz-zurueck"){laeuft(b,umzugRueckgaengig());return;}
  if(a==="uz-fertig"){UMZUG.bericht=null;closeModal(true);render();return;}
  if(a==="uz-wechseln"){UMZUG.bericht=null;laeuft(b,haushaltSetzen(id));return;}
  if(a==="uz-vertrag"){umzugMit({v:[id]});UMZUG.ansicht="vertraege";go("#/umzug?von=vertrag&id="+encodeURIComponent(id));return;}
  if(a==="uz-doks"){umzugMit({d:Object.keys(ABLAGE_WAHL)});UMZUG.ansicht="dokumente";go("#/umzug?von=dokumente");return;}
  if(a==="v-ergaenzen"){laeuft(b,vertragAusDokumenten(id));return;}
  if(a==="bh-ja"){laeuft(b,betragUebernehmen(id,b.dataset.k));return;}
  if(a==="bh-nein"){laeuft(b,betragNicht(id,b.dataset.k));return;}
  if(a==="nkm-opt"){var nkmO=b.dataset.o,nkmV=b.dataset.v;NKM[nkmO]=nkmO==="anzahl"?Number(nkmV):nkmV;nkmMerken();nkmNeuZeichnen();return;}
  if(a==="nkm-kat"){var nkmK=b.dataset.k;if(NKM.offen[nkmK])delete NKM.offen[nkmK];else NKM.offen[nkmK]=1;if(NKM.wahl&&NKM.wahl.k===nkmK&&!NKM.offen[nkmK])NKM.wahl=null;nkmNeuZeichnen();return;}
  if(a==="nkm-zelle"){nkmZelle(b.dataset.r,Number(b.dataset.i));return;}
  if(a==="nkm-wahl-start"){NKM.wahl={k:b.dataset.k,keys:{}};NKM.offen[b.dataset.k]=1;nkmNeuZeichnen();return;}
  if(a==="nkm-wahl"){var nkmR=b.dataset.r;if(NKM.wahl){if(NKM.wahl.keys[nkmR])delete NKM.wahl.keys[nkmR];else NKM.wahl.keys[nkmR]=1;}nkmNeuZeichnen();return;}
  if(a==="nkm-wahl-ende"){NKM.wahl=null;nkmNeuZeichnen();return;}
  if(a==="nkm-zus"){nkmZusammenfassenBlatt();return;}
  if(a==="nkm-zus-ok"){laeuft(b,nkmZusammenfassen());return;}
  if(a==="nkm-trennen"){laeuft(b,nkmTrennen(b.dataset.r));return;}
  if(a==="nkm-vorschlag"){laeuft(b,nkmVorschlagAnnehmen(Number(b.dataset.i)));return;}
  if(a==="nkm-nein"){laeuft(b,nkmVorschlagAblehnen(Number(b.dataset.i)));return;}
  if(a==="nk-alle"){laeuft(b,nkAlleErfassen());return;}
  if(a==="nk-modus"){nkModus(b.dataset.k);return;}
  if(a==="nk-fehler"){nkFehlerWahl(b.dataset.k);return;}
  if(a==="nk-erfassen"){nkBerichtErfassen(Number(b.dataset.i));return;}
  if(a==="nk-bericht-fertig"){NK_BERICHT=null;closeModal(true);render();return;}
  if(a==="nk-aus-dok"){var nkDok=id,nkDokZu=(dokById(id)||{}).nk_id||null;REVIEW=null;
    nkNach("#/nebenkosten"+(nkDokZu?"?id="+nkDokZu:""),function(){nkAuslesen([nkDok],nkDokZu,null);});return;}
  if(a==="nk-ki"){nkKiUmschalten(b);return;}
});

/* Formulare */
document.addEventListener("submit",function(ev){
  var f=ev.target;
  if(!f)return;
  if(f.getAttribute&&f.getAttribute("aria-busy")==="true"){ev.preventDefault();return;}
  if(f.id==="authForm"){
    ev.preventDefault();
    var btn=f.querySelector('button[type="submit"]');
    var am=btn&&btn.dataset.mode;
    laeuft(f,am==="setpass"?doSetPass():(am==="signup"?doSignup():(am==="code"?doCode():doLogin())));
    return;
  }
  if(f.id==="vForm"){ev.preventDefault();laeuft(f,speichereVertrag());return;}
  if(f.dataset.form==="haus"){ev.preventDefault();laeuft(f,hausSpeichern(f.dataset.id||null));return;}
  if(f.dataset.form==="logo"){ev.preventDefault();laeuft(f,logoSpeichern());return;}
  if(f.dataset.form==="beitreten"){ev.preventDefault();laeuft(f,beitreten());return;}
  if(f.dataset.form==="haus-loeschen"){ev.preventDefault();laeuft(f,hausLoeschen(f.dataset.id,f.dataset.verlassen==="1"));return;}
  if(f.id==="nkForm"){ev.preventDefault();laeuft(f,nkSpeichern());return;}
  if(f.id==="ztGrenzen"){ev.preventDefault();laeuft(f,ztGrenzenSpeichern());return;}
  if(f.id==="nkaFrage"){ev.preventDefault();laeuft(f,nkaFragen());return;}
  if(f.id==="nkaMerken"){ev.preventDefault();laeuft(f,nkaMerken());return;}
  if(f.id==="medForm"){ev.preventDefault();laeuft(f,medSpeichern(f.dataset.id));return;}
  if(f.id==="persForm"){
    ev.preventDefault();
    var n=val("p_name");
    if(n)laeuft(f,personAnlegen(n).then(function(r){if(r){closeModal(true);personenVerwalten();}}));
    return;
  }
});
/* Live-Vorschau im Vertragsformular + Filter in Gesundheit */
document.addEventListener("input",function(ev){
  var tid=(ev.target&&ev.target.id)||"";
  if(/^f_/.test(tid))formVorschau();
  if(tid==="sq")sucheEingabe();
  if(tid==="lsuche")logoFilter(ev.target.value);
  if(tid==="dsuche")dokFilter(ev.target.value);
  if(tid==="msuche")medSuche(ev.target.value);
  if(tid==="uzsuche")umzugFilter(ev.target.value);
  if(tid==="l_muster"){var lt=$("#l_treffer");if(lt)lt.innerHTML=logoTreffer(ev.target.value);}
  if(ev.target&&ev.target.classList&&ev.target.classList.contains("bad"))ev.target.classList.remove("bad");
});
document.addEventListener("change",function(ev){
  var el=ev.target;if(!el)return;
  if(ev.target&&ev.target.id==="nka_recherche"&&NKA){NKA.recherche=ev.target.checked;return;}
  if(el.id==="nkDatei"){var nkFs=Array.prototype.slice.call(el.files||[]),nkZ=NK_DATEI_ZIEL;NK_DATEI_ZIEL=null;el.value="";if(nkFs.length)nkDateienHochladen(nkFs,nkZ);return;}
  if(el.id==="pdfAn"){var pf=el.files&&el.files[0];el.value="";if(pf)pdfAnhaengen(el.dataset.id,pf);return;}
  if(el.id==="fWahl"){
    var fw=Array.prototype.slice.call(el.files||[]),zw=DATEI_ZIEL||{};DATEI_ZIEL=null;el.value="";
    /* Vertrag bzw. Art bleiben in der Adresse sichtbar, die Genauigkeit für diesmal reist im Ziel mit (1.29.0) */
    var qw=[];if(zw.vertrag)qw.push("vertrag="+encodeURIComponent(zw.vertrag));if(zw.art)qw.push("art="+encodeURIComponent(zw.art));
    if(fw.length){go("#/neu"+(qw.length?"?"+qw.join("&"):""));dateienVerarbeiten(fw,zw);}
    return;
  }
  if(el.id==="f_art"){el.classList.remove("bad");if(el.value)artWechseln(el.value);return;}
  if(el.id==="l_file"){logoDatei(el.files&&el.files[0]);el.value="";return;}
  if(el.id==="mfFach"){medFilter.fach=el.value;render();return;}
  if(el.id==="mfEreignis"){medFilter.ereignis=el.value;render();return;}
  if(el.id==="uzZiel"){UMZUG.ziel=el.value||null;render();return;}
  if(el.id==="mfPerson"){medFilter.person=el.value;render();return;}
  if(el.id==="mfJahr"){medFilter.jahr=el.value;render();return;}
  if(/^f_/.test(el.id||""))formVorschau();
});

/* ---- Bestätigungs-Aktionen ---- */
async function reviewZuordnen(cid){
  if(!REVIEW)return;
  var docId=REVIEW.id;
  try{
    var r=await sb.from("documents").update({contract_id:cid}).eq("id",docId);
    if(r.error)throw r.error;
    await ladeDaten();
    var ergR=await vertragErgaenzen(cid,[docId]);if(ergR.length)await ladeDaten();
    /* Danach der Abgleich: was soll vom Dokument in den Vertrag? */
    REVIEW=dokById(docId);REVIEW_WAHL=null;REVIEW_TROTZDEM=false;
    render();window.scrollTo(0,0);
    toastOk(ergaenztText(ergR,t("Dokument zugeordnet")));
  }catch(e){toast(t("Zuordnen fehlgeschlagen")+": "+errMsg(e),true);}
}
/* gruppe: {docs,ext} – mehrere Dokumente, die zusammen einen neuen Vertrag ergeben */
function reviewNeuerVertrag(art,gruppe){
  if(!gruppe&&!REVIEW)return;
  var ext=gruppe?gruppe.ext:(REVIEW.extracted||{});
  var ids=gruppe?gruppe.docs.map(function(d){return d.id;}):[REVIEW.id];
  art=art||artAusExtrakt(ext);
  oeffneForm(art,null,{
    details:detailsAusExtrakt(ext,art),
    anbieter:ext.anbieter||"",produkt:ext.produkt||"",
    kundennummer:ext.kundennummer||"",vertragsnummer:ext.vertragsnummer||"",
    vertragsstart:ext.vertragsstart||"",
    mindestlaufzeitMonate:ext.mindestlaufzeitMonate,
    kuendigungsfristMonate:ext.kuendigungsfristMonate,
    verlaengerungMonate:ext.verlaengerungMonate,
    kosten:ext.kosten,kostenIntervall:ext.kostenIntervall||"monatlich",
    _docId:ids[0],_docIds:ids,
    _person:personFuerDoks(gruppe?gruppe.docs:[REVIEW],ext)
  });
  REVIEW=null;
}

/* ---- Suche (1.31.0): eigene Seite statt Blatt ----
   Treffer nach Bereich (Verträge · Dokumente · Gesundheit · Personen), dann „Im Text gefunden“.
   Ohne Suchwort: „Zuletzt gesucht“ (je Person auf diesem Gerät, höchstens 6; gemerkt, wenn ein Treffer geöffnet wird). */
var SUCH_MAX=6,SUCHE_UHR=null;
function suchVerlaufKey(){return "ah_suchen_"+(me?me.id:"anon");}
function suchVerlauf(){
  try{var l=JSON.parse(localStorage.getItem(suchVerlaufKey())||"[]");
    return Array.isArray(l)?l.filter(function(x){return typeof x==="string"&&x.trim();}).slice(0,SUCH_MAX):[];}catch(e){return [];}
}
function sucheMerken(){
  var q=String(val("sq")||"").trim().slice(0,80);if(q.length<2)return;
  var l=suchVerlauf().filter(function(x){return x.toLowerCase()!==q.toLowerCase();});
  l.unshift(q);
  try{localStorage.setItem(suchVerlaufKey(),JSON.stringify(l.slice(0,SUCH_MAX)));}catch(e){}
}
function viewSuche(q){
  return '<div class="suchseite"><h1 class="sr">'+esc(t("Suchen"))+'</h1><div class="suchkopf">'+
      '<button class="ibtn" type="button" data-a="such-zurueck" aria-label="'+esc(t("Zurück"))+'" title="'+esc(t("Zurück"))+'">'+ic("arrow")+'</button>'+
      '<input class="inp" id="sq" type="search" data-lang="'+curLang+'" value="'+esc(q||"")+'" placeholder="'+esc(t("Verträge, Dokumente, Personen …"))+'" aria-label="'+esc(t("Suchen"))+'" autocomplete="off" spellcheck="false" enterkeyhint="search">'+
    '</div><div id="sErg" aria-live="polite"></div></div>';
}
/* Nach dem Zeichnen: Treffer zur Adresse; ein leeres Feld bekommt den Fokus (zurück aus einem Treffer nicht – sonst springt die Tastatur auf) */
function sucheBereit(){
  var f=$("#sq");if(!f)return;
  sucheLaufen();
  if(!f.value)try{f.focus({preventScroll:true});}catch(e){}
}
/* Tippen: Suchwort in die Adresse (ohne neuen Verlaufseintrag), Treffer neu */
function sucheEingabe(){
  var q=String(val("sq")||"");
  try{history.replaceState(null,"","#/suche"+(q.trim()?"?q="+encodeURIComponent(q.trim()):""));}catch(e){}
  sucheLaufen();
}
function suchGruppe(titel,zeilen){
  return zeilen.length?'<div class="sect">'+esc(titel)+'</div><section class="card"><div class="dlist">'+zeilen.join("")+'</div></section>':"";
}
function suchVerlaufHtml(){
  var l=suchVerlauf();if(!l.length)return "";
  return '<div class="sect">'+t("Zuletzt gesucht")+'</div><section class="card"><div class="dlist">'+l.map(function(x){
      return '<button class="drow3" type="button" data-a="such-wieder" data-q="'+esc(x)+'"><span class="di">'+sym("clock")+'</span>'+
        '<span class="db"><span class="dn">'+esc(x)+'</span></span><span class="go">'+ic("right",16)+'</span></button>';
    }).join("")+'</div>'+
    '<button class="lnk sweg" type="button" data-a="such-verlauf-weg">'+t("Verlauf löschen")+'</button></section>';
}
function suchVertragZeile(c){
  var a=artInfo(c.art||"sonstiges");
  return '<a class="drow3" href="#/vertrag?id='+esc(c.id)+'" data-a="such-treffer">'+
    anbieterKachel(c.anbieter,sym(a.icon),"di",18)+'<span class="db"><span class="dn">'+esc(c.anbieter||a.label)+'</span>'+
    '<span class="dm"><span>'+esc(a.label)+'</span>'+(imArchiv(c)?'<span>'+t("Archiv")+'</span>':"")+'</span></span><span class="go">'+ic("right",16)+'</span></a>';
}
function suchPersonZeile(p){
  var n=DOCS.filter(function(d){return istMed(d)&&d.person_id===p.id;}).length;
  return '<button class="drow3" type="button" data-a="such-person" data-id="'+esc(p.id)+'"><span class="di">'+sym("user")+'</span>'+
    '<span class="db"><span class="dn">'+esc(p.name||"")+'</span><span class="dm"><span>'+(n?tn(n,"{0} Arztdokument","{0} Arztdokumente"):t("Gesundheit"))+'</span></span></span>'+
    '<span class="go">'+ic("right",16)+'</span></button>';
}
function dokTrifft(d,w){return suchTrifft((istMed(d)?medSuchtext(d):dokSuchtext(d))+suchNorm(d.zusammenfassung),w);}
function vertragSuchtext(c){
  var d=c.details||{},a=artInfo(c.art||"sonstiges");
  return suchNorm([c.anbieter,c.produkt,c.kundennummer,c.vertragsnummer,a.label,personName(c.person_id),c.notizen,
    d.kennzeichen,d.marke,d.modell,d.fin,d.versnummer,d.inhaber,d.objekt,d.rufnummer,d.zaehlernummer].filter(Boolean).join(" "));
}
/* Strom, Gas, Wasser aus AllTrack: Tarif je Bereich und die dort abgelegten Dokumente */
function atSuchtext(b){var e=energieInfo(b.sp)||{};return suchNorm([artInfo(b.k).label,e.anbieter,e.kundennummer,"AllTrack"].filter(Boolean).join(" "));}
function atDokSuchtext(d){
  var b=atBereiche().find(function(x){return x.sp===d.category;});
  return suchNorm([d.filename,t(AT_ART[d.kind]||"Dokument"),b?artInfo(b.k).label:"",fmtDate(tsTag(d.created_at)),"AllTrack"].filter(Boolean).join(" "));
}
function suchAtZeile(b){
  var a=artInfo(b.k),e=energieInfo(b.sp)||{};
  return '<a class="drow3" href="#/art?k='+esc(b.k)+'" data-a="such-treffer">'+
    anbieterKachel(e.anbieter,sym(a.icon),"di",18)+'<span class="db"><span class="dn">'+esc(e.anbieter||a.label)+'</span>'+
    '<span class="dm"><span>'+esc(a.label)+'</span><span>'+t("aus AllTrack")+'</span></span></span><span class="go">'+ic("right",16)+'</span></a>';
}
function sucheLaufen(){
  var roh=String(val("sq")||"").trim(),q=roh.toLowerCase(),box=$("#sErg");
  if(!box)return;
  clearTimeout(SUCHE_UHR);
  if(q.length<2){box.innerHTML=suchVerlaufHtml();return;}
  var w=suchWoerter(q),n=w.length?8:0;   /* nur Satzzeichen getippt: kein Treffer statt alles */
  var vt=CONTRACTS.filter(function(c){return suchTrifft(vertragSuchtext(c),w);}).slice(0,n);
  var at=atBereiche().filter(function(b){return suchTrifft(atSuchtext(b),w);}).slice(0,n);
  var dk=DOCS.filter(function(d){return !istMed(d)&&dokTrifft(d,w);}).slice(0,n);
  var md=DOCS.filter(function(d){return istMed(d)&&dokTrifft(d,w);}).slice(0,n);
  var ad=AT_DOKS.filter(function(d){return suchTrifft(atDokSuchtext(d),w);}).slice(0,n);
  var ps=PERSONS.filter(function(p){return suchTrifft(suchNorm(p.name),w);}).slice(0,n);
  var html=suchGruppe(t("Verträge"),vt.map(suchVertragZeile).concat(at.map(suchAtZeile)))+suchGruppe(t("Dokumente"),dk.map(sucheDokZeile))+
    suchGruppe(t("Dokumente aus AllTrack"),ad.map(atDokZeile))+
    suchGruppe(t("Gesundheit"),md.map(sucheDokZeile))+suchGruppe(t("Personen"),ps.map(suchPersonZeile));
  box.innerHTML=html||'<p class="hint">'+tf("Nichts gefunden für „{0}“.",esc(roh))+'</p>';
  /* Volltext: was die Namen nicht finden, steht vielleicht im Text eines Scans */
  if(q.length<3)return;
  var schon={};dk.concat(md).forEach(function(d){schon[d.id]=1;});
  SUCHE_UHR=setTimeout(function(){
    volltextSuche(q).then(function(ids){
      if(String(val("sq")||"").trim().toLowerCase()!==q)return;
      var mehr=DOCS.filter(function(d){return ids.indexOf(d.id)>=0&&!schon[d.id];}).slice(0,8);
      var b2=$("#sErg");if(!mehr.length||!b2)return;
      b2.innerHTML=html+suchGruppe(t("Im Text gefunden"),mehr.map(sucheDokZeile));
    });
  },300);
}
/* Enter: Suchwort merken, Tastatur weg – die Treffer stehen schon da */
document.addEventListener("keydown",function(ev){
  if(ev.key!=="Enter"||!ev.target||ev.target.id!=="sq")return;
  ev.preventDefault();sucheMerken();try{ev.target.blur();}catch(e){}
});
function sucheDokZeile(d){return blickZeile(d,"d-open",dokKurzInhalt(d));}

var setupBusy=false;
async function setupSpeichern(){
  if(setupBusy)return;
  if(!setupWahl||!setupWahl.length){toast(t("Hake mindestens eine Art an."),true);return;}
  /* Sichtbar arbeiten: der Aufruf dauert einen Moment, und ein Knopf, bei dem
     nichts passiert, sieht aus wie ein Fehler. */
  setupBusy=true;
  var knopf=document.querySelector('[data-a="setup-save"]');
  if(knopf){knopf.disabled=true;knopf.textContent=t("Wird gespeichert …");}
  try{
    await speichereSetup(setupWahl.slice(),true);
    setupWahl=null;ERSTSTART={};
    toastOk(t("Gespeichert"));
    go("#/vertraege");
  }catch(e){
    /* Der Grund bleibt stehen, bis er gelesen wurde – nicht nur als Kurzmeldung. */
    SETUP_FEHLER=errMsg(e);
    toast(t("Speichern fehlgeschlagen")+": "+errMsg(e),true);
    render();
  }finally{setupBusy=false;}
}
/* ================= Start der App ================= */
async function boot(){
  try{sessionStorage.removeItem("ahLaden");}catch(e){}
  if(/type=recovery/i.test(location.hash)||/[?&]type=recovery/i.test(location.search))AUTH_MODE="reset";
  /* Abgelaufener oder schon benutzter Link aus der Mail: sagen, statt kommentarlos die Anmeldung zu zeigen */
  var linkFehler=/[#&?]error(_code)?=/.test(location.hash+location.search)&&/otp_expired|access_denied|invalid/i.test(location.hash+location.search);
  if(linkFehler){
    AUTH_MODE="login";AUTH_HINWEIS=AUTH_LINK_ALT;
    try{history.replaceState(null,"",location.pathname);}catch(e){}
  }
  sb.auth.onAuthStateChange(function(ereignis,sitzung){
    var neuerUser=(sitzung&&sitzung.user)||null;
    /* Passwort zurücksetzen: Sitzung merken, aber erst nach dem neuen Passwort in die App (doSetPass) */
    if(ereignis==="PASSWORD_RECOVERY"){AUTH_MODE="reset";me=neuerUser;booting=false;render();return;}
    if(AUTH_MODE==="reset"||RESET_WARTET){me=neuerUser;booting=false;return;}
    var wechsel=(neuerUser&&neuerUser.id)!==(me&&me.id),war=me;
    me=neuerUser;
    /* Abgemeldet (auch in einem anderen Tab oder weil die Sitzung ablief) oder anderes Konto:
       neu laden, damit nichts vom vorherigen Konto im Speicher bleibt */
    if(war&&wechsel){try{location.reload();return;}catch(e){}}
    if(!me){booting=false;render();return;}
    if(wechsel)starteSitzung();
  });
  try{
    var s=await sb.auth.getSession();
    me=(s&&s.data&&s.data.session&&s.data.session.user)||null;
  }catch(e){me=null;}
  /* Passwort-Link ohne gültige Sitzung: Speichern könnte nur scheitern */
  if(AUTH_MODE==="reset"&&!me){AUTH_MODE="login";AUTH_HINWEIS=AUTH_LINK_ALT;}
  if(AUTH_MODE==="reset"){booting=false;render();return;}
  if(me)await starteSitzung();
  else{booting=false;render();}
}
/* Nur ein Ladevorgang gleichzeitig (Anmelde-Ereignis und getSession kommen fast zugleich) */
var SITZUNG_LAEUFT=null;
function starteSitzung(){
  if(SITZUNG_LAEUFT)return SITZUNG_LAEUFT;
  SITZUNG_LAEUFT=sitzungLaden().then(function(){SITZUNG_LAEUFT=null;},function(e){SITZUNG_LAEUFT=null;throw e;});
  return SITZUNG_LAEUFT;
}
async function sitzungLaden(){
  booting=true;render();
  await ladeFreigabe();
  if(freigabeFehlt()){booting=false;render();return;}
  try{await ladeAlles();}
  catch(e){LADEFEHLER=errMsg(e);}
  booting=false;
  if(!location.hash)location.hash="#/start";
  render();
  appNachLaden();
}
/* Service Worker = Offline-Rückfall; nur über https, lokal würden zwischengespeicherte Stände das Testen stören */
if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("sw.js").catch(function(){});
if(window.top!==window.self)throw new Error("All-Home startet nicht in einem fremden Rahmen.");
appStart();
boot();
})();
