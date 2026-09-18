can_diameter=100;
thickness=8;
bearing_diameter=36;
thread_rod_hole=8;
motor_diameter=36;
can_space_diameter=can_diameter+motor_diameter;
total_length=can_space_diameter+bearing_diameter+motor_diameter;
difference(){
    
    cube([can_space_diameter+bearing_diameter+motor_diameter, thickness*3, can_diameter+thickness], true);
    translate([0, thickness-thickness/2, thickness])
    cube([total_length+0.1, thickness*2+0.1, can_diameter+thickness], true);
    
    translate([0, -thickness, thickness]){
        rotate([90, 0, 0])
        union(){
            cylinder(d=can_space_diameter, h=thickness+0.1, center=true);
            translate([0, thickness+can_space_diameter/2, 0])
            rotate([0, 0, -15])
            rotate([90, 0, 0])
            cube([total_length*2+0.1, thickness+0.1, can_space_diameter+thickness], true);
            
            translate([0, thickness+can_space_diameter/2, 0])
            rotate([0, 0, 15])
            rotate([90, 0, 0])
            cube([total_length*2, thickness+0.1, can_space_diameter+thickness], true);
       
        }
        rotate([0, 15, 0])
        translate([can_space_diameter/2+bearing_diameter/2-2, 0,  -thickness])
            rotate([90, 0, 0])
                cylinder(d=thread_rod_hole, h=thickness+0.1, center=true);
        rotate([0, -15, 0])
        translate([-can_space_diameter/2-bearing_diameter/2+2, 0, -thickness])
            rotate([90, 0, 0])    
                cylinder(d=thread_rod_hole, h=thickness+0.1, center=true);
        
    }
}