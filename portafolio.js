// Add published projects here with the company's name, logo path and live URL.
const clientProjects = [];

if (clientProjects.length) {
  const grid = document.querySelector('#client-projects');
  for (const { name, logo, url } of clientProjects) {
    const link = document.createElement('a');
    link.className = 'home-card client-project';
    link.href = url;
    const image = document.createElement('img');
    image.src = logo;
    image.alt = '';
    const label = document.createElement('span');
    label.textContent = name;
    link.append(image, label);
    grid.append(link);
  }
  grid.hidden = false;
  document.querySelector('#portfolio-examples').hidden = true;
}
