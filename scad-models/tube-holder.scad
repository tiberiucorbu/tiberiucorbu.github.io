wall_thikness = 1.5;
height = 12;
tube_diameter = 12;
flange_glue_surface_offset=10;
difference(){
       cylinder(d=tube_diameter, h=12, center=true);
    translate([]);
    cube()
}
