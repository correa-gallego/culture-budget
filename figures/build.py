"""Draw everything: logo, mark, glyphs, icons and the figure of the README.

    npm run figures

exports the values from the engine first and then runs this. Two runs on the same values give the
same files, byte for byte.
"""

import fig_guide
import fig_same_mass
import glyphs
import logo
import mark

if __name__ == "__main__":
    for script in (logo, mark, glyphs, fig_same_mass, fig_guide):
        script.main()
