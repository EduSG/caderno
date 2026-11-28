import { assetURL } from '../api/client';

export function ImageBlock(props: { assetId: string; caption: string; onCaption: (c: string) => void }) {
  return (
    <figure className="image-block">
      <img src={assetURL(props.assetId)} alt={props.caption} draggable={false} />
      <input value={props.caption} placeholder="Legenda" onChange={(e) => props.onCaption(e.target.value)} />
    </figure>
  );
}
