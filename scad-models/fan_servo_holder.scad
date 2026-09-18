fan = [39, 39, 28];
fan_holes = [32, 3];
fan_prop_diam=36;
servo_flange = [27, 4, 10];
base_plate_length=[20];
thickness = 2;
module base_plate(fan, thickness) {
    cube([fan.z + 20, fan.x, thickness], center = true);

}

module fan_position(fan, thickness) {
    translate([0, 0, fan.x / 2 + thickness / 2])
    children();
}

module fan_clearance(fan){
    rotate([0, 90, 0])
        cube(fan, true);
}

module fan_holder_plate(fan, fan_holes, fan_diam, thickness) {
    difference() {
        cube([thickness, fan.y, fan.x], center = true);
        rotate([0, 90, 0]) {
            cylinder(d = fan_diam, h = thickness + 0.1, center = true);
            for (i = [-1, 1])
            for (j = [-1, 1])
            translate([fan_holes.x / 2 * i, fan_holes.x / 2 * j, 0])
                cylinder(d = fan_holes.y, h = thickness + 0.1, center = true);
        }
    }
}

difference() {
    union() {
        fan_position(fan, thickness){
            translate([fan.z / 2+ thickness / 2, 0, 0])
                fan_holder_plate(fan, fan_holes, fan_prop_diam, thickness);

            translate([-fan.z /2 - thickness / 2, 0, 0]) {
                fan_holder_plate(fan, fan_holes, fan_prop_diam, thickness);
            }
        }
        fan_position(fan, thickness)
        translate([-fan.z/2, 0, 0 ])
        hull() {
            #cube([thickness, (fan.x - fan_prop_diam) / 2, fan.y], true);
            translate([-4.5, 0, -fan.x / 2 - thickness / 2])
                cube([20, (fan.x - fan_prop_diam) / 2, thickness], true);
        }


        for (i = [-1, 1])
        translate([0, 0, 0])
            cube([servo_flange.y, servo_flange.y, thickness]);


    }
    fan_position(fan, thickness)
            #fan_clearance(fan);
}