const TEXTS = {
  en: {
    start: "Replay the last 24 hours",
    replay: "Replay",
    backToNow: "Back to now",
    play: "Play",
    pause: "Pause",
    previousDay: "Previous day",
    nextDay: "Next day",
    speed: "A day in {seconds} seconds",
    skipQuiet: "Skip quiet hours",
    away: "While you were away",
    film: "Save as video",
    filmFailed: "The video was not recorded: {reason}",
    timeline: "Moment",
    loading: "Loading the history",
    blocked: "This is the past. Nothing in the house changes.",
    by: "by {name}",
    withoutHistory: "Home Assistant keeps no history of: {names}",
    failed: "The history did not load: {reason}",
  },
  nl: {
    start: "Speel de laatste 24 uur af",
    replay: "Herhaling",
    backToNow: "Terug naar nu",
    play: "Afspelen",
    pause: "Pauze",
    previousDay: "Vorige dag",
    nextDay: "Volgende dag",
    speed: "Een dag in {seconds} seconden",
    skipQuiet: "Rustige uren overslaan",
    away: "Toen je weg was",
    film: "Bewaar als video",
    filmFailed: "De video is niet opgenomen: {reason}",
    timeline: "Moment",
    loading: "De geschiedenis laden",
    blocked: "Dit is het verleden. In huis verandert er niets.",
    by: "door {name}",
    withoutHistory: "Home Assistant bewaart geen geschiedenis van: {names}",
    failed: "De geschiedenis is niet geladen: {reason}",
  },
  de: {
    start: "Die letzten 24 Stunden abspielen",
    replay: "Wiederholung",
    backToNow: "Zurück zu jetzt",
    play: "Abspielen",
    pause: "Pause",
    previousDay: "Vorheriger Tag",
    nextDay: "Nächster Tag",
    speed: "Ein Tag in {seconds} Sekunden",
    skipQuiet: "Ruhige Stunden überspringen",
    away: "Als du weg warst",
    film: "Als Video speichern",
    filmFailed: "Das Video wurde nicht aufgenommen: {reason}",
    timeline: "Zeitpunkt",
    loading: "Verlauf wird geladen",
    blocked: "Das ist die Vergangenheit. Im Haus ändert sich nichts.",
    by: "durch {name}",
    withoutHistory: "Home Assistant speichert keinen Verlauf von: {names}",
    failed: "Der Verlauf wurde nicht geladen: {reason}",
  },
  fr: {
    start: "Revoir les dernières 24 heures",
    replay: "Rediffusion",
    backToNow: "Revenir à maintenant",
    play: "Lecture",
    pause: "Pause",
    previousDay: "Jour précédent",
    nextDay: "Jour suivant",
    speed: "Une journée en {seconds} secondes",
    skipQuiet: "Passer les heures calmes",
    away: "Pendant votre absence",
    film: "Enregistrer en vidéo",
    filmFailed: "La vidéo n'a pas été enregistrée : {reason}",
    timeline: "Moment",
    loading: "Chargement de l'historique",
    blocked: "Ceci est le passé. Rien ne change dans la maison.",
    by: "par {name}",
    withoutHistory: "Home Assistant ne garde pas l'historique de : {names}",
    failed: "L'historique n'a pas été chargé : {reason}",
  },
  es: {
    start: "Repetir las últimas 24 horas",
    replay: "Repetición",
    backToNow: "Volver a ahora",
    play: "Reproducir",
    pause: "Pausa",
    previousDay: "Día anterior",
    nextDay: "Día siguiente",
    speed: "Un día en {seconds} segundos",
    skipQuiet: "Saltar las horas tranquilas",
    away: "Mientras no estabas",
    film: "Guardar como vídeo",
    filmFailed: "No se pudo grabar el vídeo: {reason}",
    timeline: "Momento",
    loading: "Cargando el historial",
    blocked: "Esto es el pasado. En la casa no cambia nada.",
    by: "por {name}",
    withoutHistory: "Home Assistant no guarda el historial de: {names}",
    failed: "No se pudo cargar el historial: {reason}",
  },
};

export const LANGUAGES = Object.keys(TEXTS);

export function textIn(language, name, values = {}) {
  const texts = TEXTS[language] ?? TEXTS[language?.split("-")[0]] ?? TEXTS.en;
  return texts[name].replace(/\{(\w+)\}/g, (_, value) => values[value]);
}

/** Writes moments the way the user chose in the profile of Home Assistant. */
export function momentWriter(hass) {
  const { language, time_format: timeFormat, time_zone: timeZone } = hass.locale;
  const twelveHours = { 12: true, 24: false }[timeFormat];
  const shared = { timeZone: timeZone === "server" ? hass.config.time_zone : undefined };
  const localeOfTime = timeFormat === "system" ? undefined : language;
  const day = new Intl.DateTimeFormat(language, { ...shared, weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(localeOfTime, { ...shared, hour: "2-digit", minute: "2-digit", hour12: twelveHours });
  return { day: (moment) => day.format(moment), time: (moment) => time.format(moment) };
}
