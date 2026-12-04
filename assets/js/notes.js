const search = document.querySelector('#note-search')
const notes = [...document.querySelectorAll('.note')]
const empty = document.querySelector('#search-empty')

search.disabled = false
search.addEventListener('input', () => {
  const query = search.value.trim().toLowerCase()
  for (const note of notes) {
    note.hidden = !note.textContent.toLowerCase().includes(query)
  }
  empty.hidden = notes.some(note => !note.hidden)
})
