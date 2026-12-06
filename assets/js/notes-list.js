"use strict";

function createNoteList(notes) {
  const list = document.createElement("ul");
  list.className = "note-list";
  list.setAttribute("role", "list");

  for (const note of notes) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    const date = document.createElement("time");

    link.className = "note-title";
    link.href = `notes/reader.html?id=${encodeURIComponent(note.id)}`;
    link.textContent = note.title;
    date.className = "note-date";
    date.dateTime = note.date;
    date.textContent = note.date;

    item.append(date, link);
    list.append(item);
  }

  return list;
}

function renderNotes() {
  const container = document.getElementById("home-notes");
  const notes = window.noteCatalog?.notes;
  if (!container || !Array.isArray(notes)) return;

  if (notes.length === 0) {
    const message = document.createElement("p");
    message.textContent = "还没有发布笔记。";
    container.replaceChildren(message);
    return;
  }

  container.replaceChildren(createNoteList(notes));
}

renderNotes();
