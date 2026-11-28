// Click a paper's figure to see it large, with its credit. Without JavaScript the link opens the image.
(function () {
  "use strict";
  var links = document.querySelectorAll("a[data-figure]");
  if (!links.length || typeof HTMLDialogElement === "undefined") return;

  var dialog = document.createElement("dialog");
  dialog.className = "figure-dialog";
  dialog.innerHTML =
    '<form method="dialog"><button class="figure-close" aria-label="Close">Close</button></form>' +
    '<figure><img alt=""><figcaption><p class="figure-title"></p><p class="figure-credit"></p></figcaption></figure>';
  document.body.appendChild(dialog);
  var image = dialog.querySelector("img"), title = dialog.querySelector(".figure-title"), credit = dialog.querySelector(".figure-credit");

  function show(link) {
    // Never show the figure larger than its own pixels: enlarging only blurs it.
    var width = link.getAttribute("data-width");
    if (width) image.style.setProperty("--natural-width", width + "px");
    else image.style.removeProperty("--natural-width");
    image.src = link.href;
    image.alt = link.getAttribute("aria-label") || "";
    title.textContent = "";
    var label = document.createElement("b");
    label.textContent = link.getAttribute("data-label") + ". ";
    var paper = document.createElement("a");
    paper.href = link.getAttribute("data-paper");
    paper.textContent = link.getAttribute("data-title");
    title.appendChild(label);
    title.appendChild(paper);

    credit.textContent = "";
    var text = link.getAttribute("data-credit"), licenseUrl = link.getAttribute("data-license-url");
    if (licenseUrl) {
      credit.appendChild(document.createTextNode("Reproduced from the article under "));
      var license = document.createElement("a");
      license.href = licenseUrl; license.rel = "license"; license.textContent = text;
      credit.appendChild(license);
      credit.appendChild(document.createTextNode("."));
    } else if (text) credit.textContent = text;
    var full = document.createElement("a");
    full.className = "figure-full";
    full.href = link.href; full.target = "_blank"; full.rel = "noopener";
    full.textContent = "Open full size";
    credit.appendChild(document.createTextNode(" "));
    credit.appendChild(full);
    dialog.showModal();
  }

  Array.prototype.forEach.call(links, function (link) {
    link.addEventListener("click", function (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;   // let people open it in a new tab
      event.preventDefault();
      show(link);
    });
  });
  dialog.addEventListener("click", function (event) { if (event.target === dialog) dialog.close(); });   // click outside the figure
  dialog.addEventListener("close", function () { image.removeAttribute("src"); });
})();
