// Search and type filters for the Publications page.
// Without JavaScript the full list is shown and the controls stay hidden.
(function () {
  "use strict";
  var tools = document.querySelector("[data-pub-tools]");
  if (!tools) return;
  tools.hidden = false;

  var search = document.getElementById("pub-search");
  var chips = Array.prototype.slice.call(tools.querySelectorAll(".chip"));
  var items = Array.prototype.slice.call(document.querySelectorAll(".pub"));
  var years = Array.prototype.slice.call(document.querySelectorAll("[data-year]"));
  var count = document.getElementById("pub-count");
  var empty = document.getElementById("pub-empty");
  var labels = { all: "publications", journal: "journal articles", preprint: "preprints", abstract: "conference abstracts" };
  var hashes = { "#journal": "journal", "#preprints": "preprint", "#abstracts": "abstract" };
  var filter = hashes[location.hash] || "all";

  function apply() {
    var words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    items.forEach(function (item) {
      var text = item.getAttribute("data-search");
      var ok = (filter === "all" || item.getAttribute("data-type") === filter) &&
        words.every(function (w) { return text.indexOf(w) !== -1; });
      item.hidden = !ok;
      if (ok) shown++;
    });
    years.forEach(function (section) {
      section.hidden = !section.querySelector(".pub:not([hidden])");
    });
    chips.forEach(function (chip) {
      chip.setAttribute("aria-pressed", String(chip.getAttribute("data-filter") === filter));
    });
    count.textContent = shown + " " + (shown === 1 ? labels[filter].replace(/s$/, "") : labels[filter]) +
      (words.length ? " matching “" + search.value.trim() + "”" : "") + ". Lab members are shown in bold.";
    empty.hidden = shown !== 0;
  }

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      filter = chip.getAttribute("data-filter");
      var hash = Object.keys(hashes).filter(function (h) { return hashes[h] === filter; })[0] || "";
      history.replaceState(null, "", hash || location.pathname);
      apply();
    });
  });
  search.addEventListener("input", apply);
  document.querySelector("[data-reset]").addEventListener("click", function () {
    search.value = "";
    filter = "all";
    history.replaceState(null, "", location.pathname);
    apply();
    search.focus();
  });
  apply();
})();
