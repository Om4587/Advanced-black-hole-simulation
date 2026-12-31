# Advanced black hole simulation: project notes

![Gargantua, film style](Screenshots/bh-03-gargantua.jpg)

A black hole simulator that runs in the browser. Every pixel is a light ray, traced live on the graphics card through the curved space around a spinning black hole.

> [!TIP]
> **Run it**
>
> Open `black-hole-simulator.html` in Chrome or Edge. It is the whole app in one file, with nothing to install.

- **See it:** [A tour of the app](#a-tour-of-the-app) · [Black holes to visit](#black-holes-to-visit)
- **Understand it:** [How one picture is made](#how-one-picture-is-made) · [The physics](#the-physics) · [Accuracy](#accuracy)
- **Work on it:** [Changing the app](#changing-the-app) · [Still to test](#still-to-test)

---

## A tour of the app

```mermaid
graph LR
    A[Choose a hole] --> B[Look around] --> C[See why it looks so]
    C --> D[Fall in]
    C --> E[Orbit lab]
```

### Observe

The picture fills the screen, with the key numbers at the lower left and every setting in the panel on the right.

![The simulator with its settings panel](Screenshots/bh-01-overview.jpg)

| Input | Action |
|---|---|
| Drag | Move around the hole |
| Scroll | Change distance |
| Space | Pause or play |
| R | Reset the camera |
| H | Hide or show the panel |

### See why it looks that way

Turn on the guides to name each part. The dashed line is the shadow's edge predicted by the exact formula.

![The parts of the picture, named](Screenshots/bh-02-parts-named.jpg)

| Gravity bends light | Bending switched off |
|---|---|
| ![The disk with light bending](Screenshots/bh-15-bending.jpg) | ![The same view without light bending](Screenshots/bh-09-no-bending.jpg) |
| The far side of the disk is lifted into view. | The same disk is only a flat, tilted ring. |

The **shift map** colours the disk by how much energy its light gains or loses. Blue gas is coming towards you and red gas is moving away. Close to the hole, gravity reddens the light as well.

![Shift map of the disk](Screenshots/bh-08-shift-map.jpg)

### Fall in

The camera drops freely through the event horizon while the app shows your distance, time left, speed and tidal stretch.

| Just outside | Past the horizon |
|---|---|
| ![Falling in, just outside the horizon](Screenshots/bh-10-fall-outside.jpg) | ![Falling in, past the horizon](Screenshots/bh-11-fall-inside.jpg) |
| 49 minutes to go, at 54.8% of light speed. | Sky still in view, but no path leads out. |

### Orbit lab

Drag to launch matter or light, or pick a ready-made launch. The panel shows the energy, the laps and the calculation error.

**Zoom and whirl:** the particle swoops in, circles close to the hole several times, then flies back out.

![Zoom and whirl orbit](Screenshots/bh-12-lab-whirl.jpg)

| Turning ellipse | Beam of light |
|---|---|
| ![A turning elliptical orbit](Screenshots/bh-14-lab-ellipse.jpg) | ![A beam of light bent by the hole](Screenshots/bh-13-lab-light.jpg) |
| The orbit turns an extra 72.9° each trip. | Close rays are captured, the rest are bent. |

---

## Black holes to visit

| M87* | Sagittarius A* |
|---|---|
| ![M87*, blurred like the telescope picture](Screenshots/bh-04-m87.jpg) | ![Sagittarius A*](Screenshots/bh-05-sagittarius-a.jpg) |
| **Cygnus X-1** | **GW150914** |
| ![Cygnus X-1 with an orbiting star](Screenshots/bh-06-cygnus-x1.jpg) | ![GW150914 after the merger, with no gas](Screenshots/bh-07-gw150914.jpg) |

| Preset | Mass (suns) | Spin | Horizon, across |
|---|---|---|---|
| Fast-spinning giant (imagined) | 100 million | 0.9 | 424 million km |
| Hole that does not spin (imagined) | 10 | 0 | 59.1 km |
| Gargantua, film style | 100 million | 0.6 | 532 million km |
| M87* | 6.5 billion | 0.9 (a guess) | 27.6 billion km |
| Sagittarius A* | 4.3 million | 0.9 (uncertain) | 18.2 million km |
| Cygnus X-1 | 21.2 | 0.998 | 66.6 km |
| GW150914, after the merger | 62 | 0.67 | 319 km |

---

## How one picture is made

```mermaid
graph TD
    A[Your settings] --> B[Set up the camera's view]
    B --> C[Trace one light ray per pixel, backwards]
    C --> D{What did it hit?}
    D -->|Falls in| E[Black shadow]
    D -->|Meets gas| F[Glowing, shifted colour]
    D -->|Escapes| G[Bent view of the sky]
    E --> H[Average samples, add glow, set brightness]
    F --> H
    G --> H
    H --> I[Picture on screen]
```

## The physics

Units are $G = c = M = 1$, and $a$ is the spin.

| Part | How it is done |
|---|---|
| Spacetime | Kerr metric in Kerr-Schild form, which stays well behaved at the horizon |
| Motion | Light and matter follow geodesics, integrated with fourth-order Runge-Kutta |
| Disk | Page-Thorne flux for a thin disk, glowing as a blackbody |
| Colour | Doppler and gravitational shifts applied to that glow |

```math
g_{\mu\nu} = \eta_{\mu\nu} + f k_\mu k_\nu
\qquad
r_+ = 1 + \sqrt{1 - a^2}
\qquad
b_{\text{shadow}} = \sqrt{27} \approx 5.196 \quad (a = 0)
```

From left to right: the metric, the horizon's radius, and the shadow's radius without spin for a distant viewer.

## Accuracy

> [!NOTE]
> **Checked**
>
> - All tests in `tests.html` pass.
> - The shadow edge matches the exact formula to about half a pixel at the Low, Mid and High settings.
> - In free fall, 7 of about 37,000 light rays disagreed with slower, high-precision calculations, all at the shadow's edge.

> [!IMPORTANT]
> **Not real physics**
>
> - The gas swirls and star field are artistic, and the user picks the disk's colour temperature.
> - The orbiting star is a plain sphere that tides do not stretch.
> - The fall stops just short of the centre, where the equations cannot be trusted.

---

## Changing the app

```mermaid
graph LR
    A[Edit the code] --> B{Tests pass?}
    B -->|No| A
    B -->|Yes| C[Pack one file]
    C --> D[Look at it]
    D --> E[Update GitHub]
```

| File | Contents |
|---|---|
| `index.html` | Page layout and styles |
| `physics.js` | Kerr metric, geodesics, disk model and checks |
| `renderer.js` | WebGL2 renderer and shaders |
| `lab.js` | Orbit lab |
| `app.js` | Controls, presets and main loop |
| `tests.html` | Physics tests: open it to run them |
| `black-hole-simulator.html` | The whole app, packed into one file |

> [!WARNING]
> **Pack again after every change**
>
> `black-hole-simulator.html` is a packed copy, so editing the other files does not update it.

<details>
<summary><b>How to pack it</b></summary>

Run this in PowerShell from the project folder:

```powershell
$page = [IO.File]::ReadAllText("$PWD\index.html")
foreach ($n in 'physics', 'renderer', 'lab', 'app') { $page = $page.Replace("<script src=`"$n.js`"></script>", "<script>`n" + [IO.File]::ReadAllText("$PWD\$n.js") + "</script>") }
[IO.File]::WriteAllText("$PWD\black-hole-simulator.html", $page)
```

</details>

<details>
<summary><b>Bugs worth remembering</b></summary>

- **False bright disc inside the shadow during free fall:** near the horizon, one integration step could become far too long. Limiting how much the momentum can change per step fixed it.
- **Orbit lab blowing up at spin 0.998:** the same cause near the inner horizon, with the same fix.

</details>

## Still to test

- [x] Runs on the RTX 3050 (every screenshot here was made on it, at High)
- [ ] Firefox and Safari
- [ ] A real phone, including pinch to zoom
- [ ] Accuracy at the Ultra setting
