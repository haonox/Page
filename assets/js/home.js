(() => {
  const sections = [...document.querySelectorAll("main > section")];
  const links = document.querySelectorAll(".sidebar nav a");
  const art = document.querySelector("#art");

  function showSection() {
    const hash = location.hash.slice(1);
    const id = hash === "posts" ? "notes" : hash;
    const current = sections.find(section => section.id === id) || sections[0];
    for (const section of sections) section.hidden = section !== current;
    for (const link of links) {
      if (link.hash === `#${current.id}`) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    art.hidden = current.id !== "home";
    document.title = current.id === "home"
      ? "刘文豪 / Wenhao Liu"
      : `${current.querySelector("h1").textContent} · Wenhao Liu`;
    if (hash === "experience") document.getElementById(hash).scrollIntoView();
    else window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", showSection);
  showSection();
})();
