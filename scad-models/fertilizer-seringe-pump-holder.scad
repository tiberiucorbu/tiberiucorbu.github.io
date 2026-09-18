pump_header_min_diameter = 40;
pump_header_height = 19;
pump_header_flange_hole_distance = 24; // from center
pump_tube_side_distance = 7.5; // from center
pump_header_flange_hole_diameter = 4; // from center
seringe_diameter = 30.8;
seringe_mounting_height = 10;
seringe_needle_tube_center_offset = 0; // mm
seringe_needle_tube_spacing_diameter = 10;
seringe_needle_tube_height = 12;
t_tube_diameter = 8;
wall_thickness = 1.5;
height = max(t_tube_diameter + seringe_mounting_height + seringe_needle_tube_height + wall_thickness * 2,
    pump_header_height + wall_thickness * 2);
width = max(seringe_diameter + wall_thickness * 2, (pump_header_flange_hole_distance + wall_thickness) * 2);

half_width = width / 2;
third_width = width / 3;
length = width + third_width * 2;

module pump_holder() {
    difference() {

        // main body block
        union() {
            cube([width, length, height], center = true);
            translate([0, length / 2 - pump_header_min_diameter / 2 - wall_thickness, 0]) {
                translate([pump_header_flange_hole_distance, 0, 0])
                    cylinder(d = pump_header_flange_hole_diameter * 3, h = height, center = true);
                translate([-pump_header_flange_hole_distance, 0, 0])
                    cylinder(d = pump_header_flange_hole_diameter * 3, h = height, center = true);
            }
        }
        translate([0, 0, height/2 - (height - pump_header_height) / 2 ])
        difference(){
            cube([(pump_header_flange_hole_distance+pump_header_flange_hole_diameter+wall_thickness)*2+1, length+1, height - pump_header_height], true);
            translate([0,-length / 2 + (seringe_diameter) / 2 + wall_thickness, 0])
            cylinder(d=(seringe_diameter + wall_thickness*2), h = height - pump_header_height+1, center=true);
        }
        // Holes :
        // Seringe spacing
        translate([0, -length / 2 + seringe_diameter / 2 + wall_thickness, 0]) {
            // Seringe body holder hole
            translate([0, 0, height / 2 - seringe_mounting_height / 2])
                cylinder(d = seringe_diameter, h = seringe_mounting_height + 1, center = true);
            // Seringe needle tube holder
            translate([seringe_needle_tube_center_offset, 0, 0])
                cylinder(d = seringe_needle_tube_spacing_diameter + 1, h = height, center = true);
        }

        // Pump spacing
        translate([0, length / 2 - pump_header_min_diameter / 2 - wall_thickness, 0]) {
            // Seringe body holder hole

            cylinder(d = pump_header_min_diameter, h = height + 1, center = true);
            translate([0, -pump_header_min_diameter / 4, 0])
                cube([pump_header_min_diameter, pump_header_min_diameter / 2, height + 1], center = true);


            translate([pump_header_flange_hole_distance, 0, 0])
                cylinder(d = pump_header_flange_hole_diameter, h = height + 1, center = true);
            translate([-pump_header_flange_hole_distance, 0, 0])
                cylinder(d = pump_header_flange_hole_diameter, h = height + 1, center = true);
        }
        // Move to the bottom
        translate([0, 0, -height / 2 + t_tube_diameter / 2]) {
            // T Tube connector spacer
            translate([-pump_tube_side_distance, 0, 0])
            rotate([90, 0, 0]) {
                cylinder(d = t_tube_diameter, h = length-wall_thickness*2, center = true);
                translate([0, -t_tube_diameter/2, 0])
                    cube([t_tube_diameter, t_tube_diameter, length-wall_thickness*2], center = true);
            }
            translate([0, -length/2+t_tube_diameter/2+wall_thickness, 0])
            rotate([90, 0, 90]) {
                cylinder(d = t_tube_diameter, h = 100, center = true);
                translate([0, -t_tube_diameter/2, 0])
                    cube([t_tube_diameter, t_tube_diameter, 100], center = true);
            }

            // serige connector
            translate([pump_tube_side_distance, 0, 0])
                rotate([90, 0, 0]) {
                    cylinder(d = t_tube_diameter, h = length-wall_thickness*2, center = true);
                    translate([0, -t_tube_diameter/2, 0])
                        cube([t_tube_diameter, t_tube_diameter, length-wall_thickness*2], center = true);
                }
        }

    }
}

pump_holder();
