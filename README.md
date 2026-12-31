# Advanced black hole simulation

An interactive black hole simulator that runs in the browser. Every pixel is a light ray traced live on the graphics card through the curved spacetime of a spinning (Kerr) black hole.

![A Gargantua-style black hole in the simulator](Screenshots/bh-03-gargantua.jpg)

**[See the project notes](NOTES.md)** for a tour with screenshots, workflow diagrams and accuracy checks.

## Run it

Download `black-hole-simulator.html` and open it in a browser that supports WebGL2, such as Chrome or Edge. It is the whole app in one file, with nothing to install.

To work on the code, open `index.html` instead and keep the four `.js` files beside it.

## What it does

- **Observe:** move around the hole and change its spin, mass, gas disk, sky and camera.
- **Presets:** M87* (with Event Horizon Telescope style blur), Sagittarius A*, Cygnus X-1, the GW150914 remnant, a Gargantua-style hole and others.
- **Fall in:** ride through the event horizon while the app shows your remaining time, speed and tidal stretch.
- **Orbit lab:** launch matter or light by dragging and watch how it moves.

## Controls

| Input | Action |
|---|---|
| Drag | Move around the hole |
| Scroll | Change distance |
| Space | Pause or play |
| R | Reset the camera |
| H | Hide or show the panel |

## The physics

- Light and matter follow geodesics of the Kerr metric in Kerr-Schild coordinates, integrated with fourth-order Runge-Kutta.
- The disk uses the Page-Thorne flux for a thin relativistic disk, with Doppler and gravitational shifts applied to a blackbody spectrum.
- Hovering, orbiting and free-falling cameras each use their own local reference frame.

Open `tests.html` to run the physics tests. The app also has a "Check the physics now" button under "How it works".

### What is not physical

- The gas swirls and the star field are artistic, and the disk's colour temperature is chosen by the user.
- The orbiting star is a plain sphere that is not stretched by tides.
- The fall stops just short of the centre, where the equations cannot be trusted.

## Files

| File | Contents |
|---|---|
| `black-hole-simulator.html` | The whole app in one file |
| `index.html` | Page layout and styles |
| `physics.js` | Kerr metric, geodesics, disk model and checks |
| `renderer.js` | WebGL2 renderer and shaders |
| `lab.js` | Orbit lab |
| `app.js` | Controls, presets and main loop |
| `tests.html` | Physics tests |
| [`NOTES.md`](NOTES.md) | Project notes with screenshots and diagrams |
| [`Screenshots`](Screenshots) | Pictures from the simulator |
