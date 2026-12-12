import '@/features/worksheets/material-picture.css';

const pictures = import.meta.glob<string>('/src/features/worksheets/pictures/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});
const source = (id: string) => pictures['/src/features/worksheets/pictures/' + id + '.webp'];
export function MaterialPicture(props: { id: string }) {
  return (
    <img
      class="material-picture"
      alt=""
      src={source(props.id) ?? source('notebook')}
      width="768"
      height="248"
      decoding="async"
    />
  );
}
