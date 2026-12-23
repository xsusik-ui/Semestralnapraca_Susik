// Nacitava sa v <head>, aby stranka pri otvoreni nezablikala inou temou.
// Volba je ulozena v localStorage, takze ostane aj po obnoveni stranky.
document.documentElement.dataset.tema = localStorage.getItem("tema") || "tmava";
