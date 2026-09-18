$fa = 0.5;
$fn = 255;
module suunto9UsbCCharger() {
    difference() {
        cylinder(d = 30, h = 20, center = true);

        translate([0, 0, 20 / 2 - 2.2 / 2])
            cylinder(d1 = 25, d2 = 27, h = 2.3, center = true);

        translate([14.6 / 2, 0, 0])
            cylinder(d = 4.2, h = 20, center = true);
        translate([-14.6 / 2, 0, 0])
            cylinder(d = 4.2, h = 20, center = true);

        translate([0, 0, -20 / 2 + 9.5 / 2])
            cylinder(d = 25, h = 9.8, center = true);
             translate([0, -2, -5])
            rotate([15, 0, 0]) {
                cube([11, 28, 5], center = true);

            }
        translate([0, 0, -13])
            rotate([15, 0, 0]) {

                cube([50, 50, 13], center = true);
            }
    }
}

suunto9UsbCCharger();
