/* One example at a time: beside the list on a wide screen, and under its name on a phone. Without this file the page shows all of them. */
const show = document.querySelector(".show");
const stage = show.querySelector(".stage");
const wide = matchMedia("(min-width: 900px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const items = [...show.querySelectorAll("li[id]")].map((element) => {
  const title = element.querySelector("h3");
  const button = document.createElement("button");
  const scene = element.querySelector(".scene");
  scene.id = `${element.id}-example`;
  button.type = "button";
  button.textContent = title.textContent;
  button.setAttribute("aria-controls", scene.id);
  title.replaceChildren(button);
  return { element, button, scene };
});
let now;

/** Putting the scene in its place also starts its animation again. */
function pick(item) {
  now?.element.append(now.scene);
  for (const { element, button } of items) {
    element.classList.toggle("on", element === item?.element);
    button.setAttribute("aria-expanded", String(element === item?.element));
  }
  now = item;
  if (!item) return;
  if (wide.matches) stage.replaceChildren(item.scene);
  else item.element.append(item.scene);
}
/** They follow one another until somebody touches one. */
function byHand() {
  show.classList.remove("auto");
}

document.documentElement.classList.add("js");
stage.hidden = false;
for (const item of items) {
  item.button.addEventListener("click", () => {
    byHand();
    pick(!wide.matches && now === item ? undefined : item);
    history.replaceState(null, "", now ? `#${item.element.id}` : location.pathname + location.search);
    // The one that closes above moves the page: the name stays where the finger is.
    if (now && !wide.matches && item.button.getBoundingClientRect().top < 0) item.element.scrollIntoView({ block: "start" });
  });
  item.button.addEventListener("animationend", (event) => {
    if (event.animationName === "wait") pick(items[(items.indexOf(item) + 1) % items.length]);
  });
}
wide.addEventListener("change", () => pick(now ?? items[0]));

const asked = items.find(({ element }) => `#${element.id}` === location.hash);
if (!asked && !calm) show.classList.add("auto", "hold");
pick(asked ?? items[0]);
asked?.element.scrollIntoView({ block: wide.matches ? "center" : "start" });

// It waits while nobody sees it, and while somebody reads.
let seen = false;
let reading = false;
const hold = () => show.classList.toggle("hold", !seen || reading);
new IntersectionObserver(([entry]) => {
  seen = entry.isIntersecting;
  hold();
}, { threshold: 0.35 }).observe(stage);
stage.addEventListener("pointerenter", (event) => {
  reading = event.pointerType === "mouse";
  hold();
});
stage.addEventListener("pointerleave", () => {
  reading = false;
  hold();
});
