const menuOpenButton = document.getElementById('menu-open');
    const menuCloseButton = document.getElementById('menu-close');
    const sidebar = document.getElementById('sidebar');
    const sidebarBackdrop = document.getElementById('sidebar-backdrop');

    function setMenuOpen(isOpen) {
      document.body.classList.toggle('menu-open', isOpen);
      menuOpenButton.setAttribute('aria-expanded', String(isOpen));
      sidebar.setAttribute('aria-hidden', String(!isOpen));
      sidebar.inert = !isOpen;
      if (isOpen) menuCloseButton.focus();
      else menuOpenButton.focus();
    }

    menuOpenButton.addEventListener('click', () => setMenuOpen(true));
    menuCloseButton.addEventListener('click', () => setMenuOpen(false));
    sidebarBackdrop.addEventListener('click', () => setMenuOpen(false));
    sidebar.querySelectorAll('a:not(.disabled)').forEach((link) => {
      link.addEventListener('click', () => setMenuOpen(false));
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && document.body.classList.contains('menu-open')) {
        setMenuOpen(false);
      }
    });
