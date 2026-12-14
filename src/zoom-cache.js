"use strict";

class GridUnavailable extends Error {}

// A zoom is an affine change of screen coordinates within one chart.
// Sample the fractal on a denser grid, then move the viewing window over
// it while building the next grid in strips. No scaled frame feeds another.
class ZoomCache extends FractalRenderer {
  static grid=FractalRenderer.sampling+`
  uniform vec3 gridScale;
  void main() {
    vec2 p=(gl_FragCoord.xy*gridScale.xy-size*.5)*gridScale.z+size*.5;
    vec3 c=sampleSet(p);
    outColor=vec4(c,escapeRadius*.33333333);
  }`;

  static display=`#version 300 es
  precision highp float;
  uniform highp sampler2D currentGrid, nextGrid;
  uniform vec2 inverseSize;
  uniform vec4 currentView, nextView;
  uniform float blend;
  out vec4 outColor;
  vec3 resolve(highp sampler2D grid, vec4 view, vec2 p) {
    vec2 uv=p*view.z+view.xy;
    // The linear sampler already filters over a texel. Account for that
    // footprint when placing the four taps to avoid a second blur.
    vec2 density=vec2(textureSize(grid,0))*inverseSize*view.z;
    vec2 stride=inverseSize*view.z*sqrt(max(vec2(.09),1.-2.13/(density*density)));
    vec2 a=vec2(.125,.375)*stride;
    vec2 b=vec2(.375,-.125)*stride;
    vec4 c=.25*(texture(grid,uv+a)+texture(grid,uv-a)+
                texture(grid,uv+b)+texture(grid,uv-b));
    // Distance to the boundary grows with magnification. Keep the glow
    // continuous while the anchor changes, using the radius packed in A.
    const vec3 ink=vec3(.009,.014,.030);
    return ink+(c.rgb-ink)*exp(-4.56*c.a*(inversesqrt(view.w)-1.));
  }
  void main() {
    vec2 p=gl_FragCoord.xy*inverseSize-.5;
    vec3 c=resolve(currentGrid,currentView,p);
    if(blend>0.) c=mix(c,resolve(nextGrid,nextView,p),blend);
    float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    outColor=vec4(c+(noise-.5)/255.,1.);
  }`;

  constructor(canvas,tail,mobile) {
    super(canvas,tail,ZoomCache.grid);
    const {gl}=this;
    this.mobile=mobile;
    this.limit=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.scaleLocation=gl.getUniformLocation(this.program,"gridScale");
    this.displayProgram=FractalRenderer.compile(gl,ZoomCache.display);
    gl.useProgram(this.displayProgram);
    this.displayUniforms={};
    for(const name of ["currentView","nextView","inverseSize","blend"])
      this.displayUniforms[name]=gl.getUniformLocation(this.displayProgram,name);
    gl.uniform1i(gl.getUniformLocation(this.displayProgram,"currentGrid"),2);
    gl.uniform1i(gl.getUniformLocation(this.displayProgram,"nextGrid"),3);
    this.fbo=gl.createFramebuffer();
    this.layers=[];
  }

  dispose() {
    const {gl}=this;
    for(const layer of this.layers) gl.deleteTexture(layer.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.activeTexture(gl.TEXTURE0);
    if(this.fence) gl.deleteSync(this.fence);
    this.exporter?.dispose();
    gl.deleteProgram(this.displayProgram);
    gl.deleteFramebuffer(this.fbo);
    super.dispose();
  }

  // Keep the original four independent orbit samples for a saved PNG.
  // The export program has separate uniforms, so a half-filled grid can resume.
  drawForExport(z,f,theme) {
    try {
      this.exporter ??= new FractalRenderer(this.gl.canvas,this.tail);
      this.exporter.bind();
      this.exporter.draw(z,f,theme);
    } finally {
      this.bind();
    }
  }

  allocate(w,h) {
    const {gl}=this;
    // Bound the two RGBA8 textures, including on high-DPI monitors.
    const density=Math.min(this.mobile?1.65:2.25, this.limit/Math.max(w,h),
      Math.sqrt((this.mobile?8500000:26000000)/(w*h)));
    if(density<1.4) throw new GridUnavailable("Zoom grid exceeds texture budget");
    this.width=w;
    this.height=h;
    gl.useProgram(this.program);
    gl.uniform2f(this.u.size,w,h);
    this.tw=Math.floor(w*density);
    this.th=Math.floor(h*density);
    for(const layer of this.layers) gl.deleteTexture(layer.texture);
    this.layers=[];
    this.front=this.back=null;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    for(let i=0;i<2;i++) {
      const texture=gl.createTexture();
      this.layers.push({texture});
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,this.tw,this.th);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
        throw new GridUnavailable("Zoom grid allocation failed");
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.activeTexture(gl.TEXTURE0);
  }

  anchor(texture,z,f,offset) {
    // A turn near the edge can reveal a strip that did not fit in the
    // previous frame. Reserve just enough overscan along that trajectory.
    const pixel=2*Math.max(1.30/this.height,1.62/this.width);
    let extent=1;
    for(const dt of [.06,.15,.28]) {
      const future=z.offset(f+dt), ratio=2**-dt;
      const x=Math.abs(future[0]*ratio-offset[0])/(pixel*this.width);
      const y=Math.abs(future[1]*ratio-offset[1])/(pixel*this.height);
      extent=Math.max(extent,ratio+2*Math.max(x,y));
    }
    return {texture,depth:z.depth,f,offset,pan:z.pan,line:0,extent:extent+.003};
  }

  // Keep the BigInt exponent separate. Only the difference between nearby
  // frames is converted to Number. Reject any view outside the source grid.
  view(layer,z,f,offset) {
    const age=Number(z.depth-layer.depth)+f-layer.f;
    if(age<0 || age>.42) return null;
    const ratio=2**-age;
    const pixel=2*Math.max(1.30/this.height,1.62/this.width);
    const x=(offset[0]*ratio-layer.offset[0])/(pixel*this.width);
    const y=(offset[1]*ratio-layer.offset[1])/(pixel*this.height);
    if(Math.max(Math.abs(x),Math.abs(y))+.5*ratio>.5*layer.extent) return null;
    return {x:x/layer.extent+.5,y:y/layer.extent+.5,scale:ratio/layer.extent,ratio,age};
  }

  strip(layer,z,f,theme,lines) {
    const {gl,tw,th}=this;
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,layer.texture,0);
    gl.useProgram(this.program);
    gl.viewport(0,0,tw,th);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0,layer.line,tw,Math.min(lines,th-layer.line));
    if(layer.line===0) {
      gl.uniform3f(this.scaleLocation,gl.canvas.width/tw,gl.canvas.height/th,layer.extent);
      super.draw(z,f,theme);
    } else {
      // The orbit texture and grid program retain the anchor's uniforms
      // between strips, even if the live camera has crossed a doubling.
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    layer.line+=lines;
    this.markStrip();
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  }

  // Never wait synchronously for a slow GPU. Let the browser process
  // input while the previous strip finishes. A lost fence cannot stall us.
  busy(now) {
    const {gl,fence}=this;
    if(!fence) return false;
    if(now-this.submitted<250 && gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)
      return true;
    gl.deleteSync(fence);
    this.fence=null;
    return false;
  }

  markStrip() {
    const {gl}=this;
    if(this.fence) gl.deleteSync(this.fence);
    this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    this.submitted=performance.now();
  }

  draw(z,f,theme=0,preparing=false) {
    const {gl,displayUniforms:u}=this;
    const {width:w,height:h}=gl.canvas;
    if(w!==this.width || h!==this.height) this.allocate(w,h);
    const offset=z.offset(f);
    let view=this.front && this.camera===z && this.theme===theme &&
      this.revision===z.stream.revision && this.front.pan===z.pan &&
      this.view(this.front,z,f,offset);
    const anchor=texture=>this.anchor(texture,z,f,offset);
    if(!view) {
      this.front=anchor(this.layers[0].texture);
      this.back=null;
      view=this.view(this.front,z,f,offset);
    }
    if(this.front.line<this.th) {
      this.strip(this.front,z,f,theme,preparing ? Math.ceil(this.th/6) : this.th);
      if(this.front.line<this.th) {
        // No default framebuffer draw yet. WebKit may otherwise leave
        // offscreen-only commands queued until the first presentation.
        gl.flush();
        return false;
      }
    }
    // Avoid making the next GPU submission heavier after a late frame.
    // Track sustained speed changes, spreading each grid over most of its lifetime.
    const dt=Math.max(0,view.age-(this.previousAge||0));
    if(!view.age) this.stride=0;
    if(dt>0) {
      const previous=this.stride || dt;
      this.stride=previous+.2*(Math.min(dt,previous*1.5)-previous);
    }
    this.previousAge=view.age;
    let next=view,blend=0;
    if(!this.back && view.age>=.12) {
      const spare=this.layers.find(layer=>layer.texture!==this.front.texture);
      this.back=anchor(spare.texture);
    }
    if(this.back) {
      const back=this.back;
      const position=this.view(back,z,f,offset);
      if(!position) {
        this.back=null;
      } else {
        if(back.line<this.th) {
          const budget=Math.max(1/64,(this.stride||dt)/.09);
          this.strip(back,z,f,theme,Math.ceil(this.th*Math.min(1,budget)));
        }
        if(back.line>=this.th) {
          next=position;
          const t=Math.max(0,Math.min(1,(position.age-.09)/.03));
          blend=t*t*(3-2*t);
          if(t===1) {
            this.front=back;
            this.back=null;
            this.previousAge=position.age;
            view=position;
            blend=0;
          }
        }
      }
    }
    gl.viewport(0,0,w,h);
    gl.useProgram(this.displayProgram);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D,this.front.texture);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D,this.back?.texture || this.front.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.inverseSize,1/w,1/h);
    gl.uniform4f(u.currentView,view.x,view.y,view.scale,view.ratio);
    gl.uniform4f(u.nextView,next.x,next.y,next.scale,next.ratio);
    gl.uniform1f(u.blend,blend);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
}
