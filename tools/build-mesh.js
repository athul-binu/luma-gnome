// Regenerate the six small, static Today textures with gjs -m tools/build-mesh.js.
// Keep the interpolation and sample grid identical to the design preview.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const meshes = {
    ember:    [['210f1b','9c4b29','892545','61323b'], [[.86,.27],[.07,.62],[.24,.09]]],
    tide:     [['08232b','186260','10706b','135146'], [[.04,.04],[1.04,.52],[.08,.77]]],
    lagoon:   [['0b1736','1254b1','067f92','483b93'], [[.97,.09],[.07,.38],[.73,.79]]],
    iris:     [['160f2b','5b48a8','983e83','353c86'], [[.18,.03],[.98,.36],[.10,.65]]],
    juniper:  [['061f1b','226a51','74742e','10515b'], [[.09,.18],[.98,.65],[.34,.79]]],
    obsidian: [['101116','454956','34485c','353039'], [[.02,.02],[.98,.42],[.21,.80]]],
};
const assets = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent()
    .resolve_relative_path('extension/assets');
const width = 160, height = 266;
for (const [name,[palette,centers]] of Object.entries(meshes)) {
    const colors = palette.map(hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)));
    const pixels = new Uint8Array(width*height*3);
    let offset = 0;
    for (let y=0;y<height;y++) {
        const v = y/(height-1);
        const shade = 1-.45*v**5;
        for (let x=0;x<width;x++) {
            const u = x/(width-1);
            const px = u+.125*Math.sin(v*6.4+u*1.9);
            const py = v+.065*Math.sin(4.5*u+2*v);
            const weights = centers.map(([cx,cy],k)=>{
                const dx = (px-cx)/(k===2 ? .72 : .61);
                const dy = (py-cy)/(k===1 ? .32 : .28);
                return Math.exp(-1.19*(dx*dx+dy*dy));
            });
            const total = Math.max(1,weights.reduce((sum,w)=>sum+w,0));
            for (let c=0;c<3;c++) {
                const base = colors[0][c];
                const value = weights.reduce((n,w,k)=>n+w/total*(colors[k+1][c]-base),base);
                pixels[offset++] = Math.round(value*shade);
            }
        }
    }
    const image = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels),
        GdkPixbuf.Colorspace.RGB,false,8,width,height,width*3);
    image.savev(assets.get_child('mesh-'+name+'.png').get_path(),'png',[],[]);
}
