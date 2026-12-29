import '@landing/styles/motion.css';

// Observe the artwork itself: on phones the heading may be visible well before the illustration.
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        entry.target.classList.toggle('motion--visible', entry.isIntersecting);
      }
    },
    { rootMargin: '0px 0px -6% 0px' },
  );
  for (const element of document.querySelectorAll(
    '.pulse,.field-book,.figures,.directory__pages,.image-demo__canvas,.workflow__step,.conversation,.signum',
  ))
    observer.observe(element);
}
